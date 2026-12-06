"""Give known caption text (from Gemini) exact word timings using the MMS forced aligner.

Usage:
    python mms_align.py <audio.wav (16 kHz mono)> <phrases.json> <out.json> [language]

phrases.json  : [{"start": 1.2, "end": 3.4, "text": "آپ کیسے ہیں"}, ...]   (start/end are Gemini's rough times)
out.json      : [{"ok": true, "score": 0.71, "agree": 0.92,
                  "words": [{"text": "آپ", "start": 1.31, "end": 1.52}, ...]}, ...]
                one entry per input phrase, in the same order.

The aligner never rewrites text: it only finds when each word is spoken.

How it stays accurate: the model reads the whole recording once. The text is then aligned several
times against that output, each time with a different window size and padding. A phrase is only
trusted when those independent alignments agree on where its words are, because a result that
changes with Gemini's rough times is a guess, not a measurement. Phrases that do not agree are
reported as not ok so the caller can fall back.

Needs: torch, transformers, numpy, uroman.  No C++ compiler is required.
"""
import json
import os
import re
import sys
import wave

import numpy as np

MODEL_ID = os.environ.get("UCS_ALIGNER_MODEL", "MahmoudAshraf/mms-300m-1130-forced-aligner")
SAMPLE_RATE = 16000
STRIDE_SAMPLES = 320  # the model emits one frame per 320 samples (20 ms)
STRIDE_SEC = STRIDE_SAMPLES / SAMPLE_RATE
FORWARD_CHUNK_SEC = 30.0  # audio fed to the model at once
FORWARD_OVERLAP_SEC = 2.0  # extra audio on each side of a chunk, discarded after the forward pass
MAX_WINDOW_SEC = 45.0  # hard cap on audio aligned at once
# (window length, padding, jitter seed) per pass. Each pass groups phrases differently AND nudges
# Gemini's rough times by up to JITTER_SEC at random, so a result that only holds for one particular
# set of rough times shows up as disagreement between passes.
PASSES = [(25.0, 3.0, 0), (14.0, 6.0, 1), (36.0, 2.0, 2), (20.0, 4.0, 3), (30.0, 5.0, 4)]
JITTER_SEC = 2.0
AGREE_TOLERANCE_SEC = 0.4  # two passes "agree" on a word when its start is within this
MAJORITY = 0.6  # share of passes that must agree on a word
MIN_AGREE = 0.7  # share of a phrase's words that must agree
MIN_SCORE = 0.04  # floor on the model's own confidence, to rule out pure noise
NEG = -1e30

LANG_CODES = {"ur": "urd", "pa": "pan", "pa-Arab": "urd", "pa-Guru": "pan", "hi": "hin", "auto": "urd", "quran": "ara", "ar-dua": "ara", "ar": "ara"}


def log(msg: str) -> None:
    print(msg, flush=True)


def load_wav(path: str) -> np.ndarray:
    with wave.open(path) as w:
        if w.getframerate() != SAMPLE_RATE or w.getnchannels() != 1:
            raise SystemExit("Audio must be 16 kHz mono WAV.")
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def ctc_viterbi(logp: np.ndarray, labels, blank: int):
    """Best CTC path for `labels` (token ids; -1 is a wildcard that absorbs any extra audio).

    Returns the state index for every frame, or None when the audio is too short for the text.
    """
    T = logp.shape[0]
    ext = [blank]
    for l in labels:
        ext += [l, blank]
    S = len(ext)
    ext_arr = np.array(ext)
    if T < len(labels):
        return None
    emit = logp[:, np.where(ext_arr < 0, 0, ext_arr)].copy()
    emit[:, ext_arr < 0] = 0.0  # a wildcard fits any frame equally well
    # moving two states at once (skipping a blank) is only legal between two different letters
    skip_ok = np.zeros(S, dtype=bool)
    for s in range(3, S, 2):
        skip_ok[s] = ext[s] != ext[s - 2]

    dp = np.full((T, S), NEG, dtype=np.float32)
    back = np.zeros((T, S), dtype=np.uint8)
    dp[0, 0] = emit[0, 0]
    if S > 1:
        dp[0, 1] = emit[0, 1]
    for t in range(1, T):
        prev = dp[t - 1]
        stay = prev
        step = np.concatenate(([NEG], prev[:-1]))
        jump = np.concatenate(([NEG, NEG], prev[:-2])) if S > 2 else np.full(S, NEG, dtype=np.float32)
        jump = np.where(skip_ok, jump, NEG)
        stacked = np.stack([stay, step, jump])
        choice = stacked.argmax(axis=0)
        dp[t] = stacked[choice, np.arange(S)] + emit[t]
        back[t] = choice

    end_states = [S - 1] + ([S - 2] if S > 1 else [])
    state = max(end_states, key=lambda s: dp[T - 1, s])
    if dp[T - 1, state] <= NEG / 2:
        return None
    path = np.zeros(T, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = state
        state -= int(back[t, state])
    return path


def compute_emissions(samples: np.ndarray, model, device: str):
    """Log-probabilities for the whole recording, one row per 20 ms frame."""
    import torch

    total_frames = int(np.ceil(len(samples) / STRIDE_SAMPLES))
    out = None
    chunk = int(FORWARD_CHUNK_SEC * SAMPLE_RATE) // STRIDE_SAMPLES * STRIDE_SAMPLES
    overlap = int(FORWARD_OVERLAP_SEC * SAMPLE_RATE) // STRIDE_SAMPLES * STRIDE_SAMPLES
    starts = list(range(0, max(1, len(samples)), chunk))
    for n, core_start in enumerate(starts):
        core_end = min(len(samples), core_start + chunk)
        a = max(0, core_start - overlap)
        b = min(len(samples), core_end + overlap)
        piece = samples[a:b]
        if len(piece) < 400:
            continue
        piece = (piece - piece.mean()) / (piece.std() + 1e-7)
        with torch.inference_mode():
            logits = model(torch.from_numpy(piece)[None].to(device)).logits[0]
            lp = torch.log_softmax(logits.float(), dim=-1).cpu().numpy()
        if out is None:
            out = np.full((total_frames + 4, lp.shape[1]), np.log(1e-8), dtype=np.float32)
        first_frame = a // STRIDE_SAMPLES
        keep_from = core_start // STRIDE_SAMPLES - first_frame
        keep_to = min(lp.shape[0], core_end // STRIDE_SAMPLES - first_frame + 1)
        dest = first_frame + keep_from
        piece_lp = lp[keep_from:keep_to]
        out[dest: dest + len(piece_lp)] = piece_lp[: max(0, out.shape[0] - dest)]
        log(f"PROGRESS:{int(70 * (n + 1) / len(starts))}")
    return out


def word_spans(sub, labels, owners, blank):
    """Aligns `labels` (letters, each owned by a (phrase, word) pair) inside `sub`, with free audio
    allowed before and after. Returns {owner: [first_frame, last_frame, [letter probs]]} in frames
    relative to `sub`, or None when the text does not fit."""
    path = ctc_viterbi(sub, [-1] + labels + [-1], blank)
    if path is None:
        return None
    first_frame, last_frame, best_prob = {}, {}, {}
    for t, s in enumerate(path):
        if s % 2 == 0:
            continue  # blank state
        k = (s - 1) // 2 - 1  # undo the leading wildcard
        if k < 0 or k >= len(labels):
            continue
        first_frame.setdefault(k, t)
        last_frame[k] = t
        best_prob[k] = max(best_prob.get(k, 0.0), float(np.exp(sub[t, labels[k]])))
    spans = {}
    for k, owner in enumerate(owners):
        if k not in first_frame:
            continue
        span = spans.setdefault(owner, [first_frame[k], last_frame[k], []])
        span[0] = min(span[0], first_frame[k])
        span[1] = max(span[1], last_frame[k])
        span[2].append(best_prob[k])
    return spans


def align_pass(phrases, tokens_of, logp, blank, window_sec, pad_sec, jitter_seed):
    """One alignment of every phrase, grouped into windows of `window_sec` with `pad_sec` of padding.

    With a non-zero `jitter_seed`, Gemini's rough start/end times are randomly nudged first.

    Returns a list (one entry per phrase) of {"words": [(start, end, prob)|None, ...]} or None.
    """
    n_frames = logp.shape[0]
    total_sec = n_frames * STRIDE_SEC
    results = [None] * len(phrases)
    order = range(len(phrases))  # phrases arrive in spoken order, whatever their rough times say
    rng = np.random.default_rng(jitter_seed) if jitter_seed else None
    windows = []
    for i in order:
        start = float(phrases[i].get("start", 0))
        end = float(phrases[i].get("end", start + 1))
        if rng is not None:  # draw even for empty phrases so each phrase's jitter is reproducible
            start = max(0.0, start + rng.uniform(-JITTER_SEC, JITTER_SEC))
            end = max(start + 0.5, end + rng.uniform(-JITTER_SEC, JITTER_SEC))
        if not tokens_of[i]["flat"]:
            continue
        if windows and start - windows[-1]["first_start"] <= window_sec and end - windows[-1]["first_start"] <= MAX_WINDOW_SEC - 2 * pad_sec:
            windows[-1]["items"].append(i)
            windows[-1]["last_end"] = max(windows[-1]["last_end"], end)
        else:
            windows.append({"items": [i], "first_start": start, "last_end": end})

    for win in windows:
        w_start = max(0.0, win["first_start"] - pad_sec)
        w_end = min(total_sec, win["last_end"] + pad_sec)
        f0 = int(w_start / STRIDE_SEC)
        f1 = min(n_frames, int(w_end / STRIDE_SEC) + 1)
        if f1 - f0 < 10:
            continue
        sub = logp[f0:f1]
        labels, owners = [], []
        for i in win["items"]:
            for wj, toks in enumerate(tokens_of[i]["words"]):
                for tok in toks:
                    labels.append(tok)
                    owners.append((i, wj))
        spans = word_spans(sub, labels, owners, blank)
        if spans is None:
            continue
        for i in win["items"]:
            words = []
            for wj in range(len(tokens_of[i]["words"])):
                span = spans.get((i, wj))
                if span:
                    words.append(((f0 + span[0]) * STRIDE_SEC, (f0 + span[1] + 1) * STRIDE_SEC, float(np.mean(span[2]))))
                else:
                    words.append(None)
            results[i] = words
    return results


def combine(per_pass, texts):
    """Merge the passes for one phrase into a final result (see the module docstring)."""
    passes = [p for p in per_pass if p is not None]
    n = len(texts)
    if not passes:
        return {"ok": False, "score": 0.0, "agree": 0.0, "words": []}
    # median start/end per word across passes, ignoring words a pass could not place
    med = []
    for wj in range(n):
        got = [p[wj] for p in passes if p[wj] is not None]
        if got:
            med.append((float(np.median([g[0] for g in got])), float(np.median([g[1] for g in got])), float(np.mean([g[2] for g in got])), got))
        else:
            med.append(None)
    known = [m for m in med if m]
    if not known:
        return {"ok": False, "score": 0.0, "agree": 0.0, "words": []}
    # fill unplaced words (digits, symbols) beside a neighbour
    filled = []
    for wj, m in enumerate(med):
        if m:
            filled.append([m[0], m[1]])
            continue
        prev = next((filled[j] for j in range(wj - 1, -1, -1) if med[j]), None)
        nxt = next((med[j] for j in range(wj + 1, n) if med[j]), None)
        if prev:
            filled.append([prev[1], prev[1] + 0.15])
        elif nxt:
            filled.append([max(0.0, nxt[0] - 0.15), nxt[0]])
        else:
            filled.append([0.0, 0.0])
    # agreement: a clear majority of ALL passes must put the word's start within the tolerance of the
    # median (a pass that could not place the word counts against it)
    need = max(2, int(np.ceil(MAJORITY * len(per_pass))))
    agree_flags = []
    word_evidence = {}
    for wj, m in enumerate(med):
        if m is None:
            continue
        starts = [g[0] for g in m[3]]
        ends = [g[1] for g in m[3]]
        agrees = sum(1 for x in starts if abs(x - m[0]) <= AGREE_TOLERANCE_SEC) >= need
        agree_flags.append(agrees)
        word_evidence[wj] = {
            "measured": agrees and m[2] >= MIN_SCORE,
            "onsetSpread": round(max(starts) - min(starts), 3),
            "offsetSpread": round(max(ends) - min(ends), 3),
        }
    agree = sum(agree_flags) / len(agree_flags)
    score = float(np.mean([m[2] for m in known]))
    monotonic = all(filled[j][0] <= filled[j + 1][0] + 1e-3 for j in range(n - 1))
    return {
        "ok": bool(monotonic and agree >= MIN_AGREE and score >= MIN_SCORE),
        "score": round(score, 3),
        "agree": round(agree, 3),
        "tokenCoverage": len(known) / n,
        "words": [{"text": texts[j], "start": round(filled[j][0], 3), "end": round(filled[j][1], 3),
                   **word_evidence.get(j, {"measured": False})} for j in range(n)],
    }


def enforce_order(results, phrases):
    """Phrases are spoken in order. If two accepted phrases overlap or swap, drop the one that sits
    farther from where Gemini heard it, and repeat until the accepted phrases are in order."""
    def rough(i):
        return float(phrases[i].get("start", 0))

    while True:
        accepted = [i for i in range(len(results)) if results[i]["ok"] and results[i]["words"]]
        conflict = None
        for a, b in zip(accepted, accepted[1:]):
            if results[b]["words"][0]["start"] < results[a]["words"][-1]["end"] - 0.3:
                conflict = (a, b)
                break
        if not conflict:
            return
        a, b = conflict
        worse = a if abs(results[a]["words"][0]["start"] - rough(a)) >= abs(results[b]["words"][0]["start"] - rough(b)) else b
        results[worse]["ok"] = False


ANCHOR_MARGIN_SEC = 0.2  # audio allowed beyond the neighbouring trusted phrases
MIN_SEC_PER_LETTER = 0.06  # a gap shorter than this per letter cannot hold the text


def anchor_rejected(results, texts_of, tokens_of, logp, blank):
    """Second chance for phrases the passes could not agree on.

    Phrases are spoken in order, so a run of rejected phrases must sit between the trusted phrase
    before it and the trusted phrase after it. Align the run once inside that gap, without using
    Gemini's rough times at all. Results are marked "anchored" (still not "ok"): the caller shows
    them as rough timing, but they are far closer than words spread evenly over a guess.
    """
    n = len(results)
    total_sec = logp.shape[0] * STRIDE_SEC
    anchored = 0
    i = 0
    while i < n:
        if results[i]["ok"]:
            i += 1
            continue
        j = i
        while j + 1 < n and not results[j + 1]["ok"]:
            j += 1
        run = [k for k in range(i, j + 1) if tokens_of[k]["flat"]]
        prev_end = next((results[k]["words"][-1]["end"] for k in range(i - 1, -1, -1) if results[k]["ok"] and results[k]["words"]), 0.0)
        next_start = next((results[k]["words"][0]["start"] for k in range(j + 1, n) if results[k]["ok"] and results[k]["words"]), total_sec)
        w_start = max(0.0, prev_end - ANCHOR_MARGIN_SEC)
        w_end = min(total_sec, next_start + ANCHOR_MARGIN_SEC)
        letters = sum(len(tokens_of[k]["flat"]) for k in run)
        i = j + 1
        if not run or w_end - w_start > MAX_WINDOW_SEC or w_end - w_start < letters * MIN_SEC_PER_LETTER:
            continue
        f0 = int(w_start / STRIDE_SEC)
        f1 = min(logp.shape[0], int(w_end / STRIDE_SEC) + 1)
        labels, owners = [], []
        for k in run:
            for wj, toks in enumerate(tokens_of[k]["words"]):
                for tok in toks:
                    labels.append(tok)
                    owners.append((k, wj))
        spans = word_spans(logp[f0:f1], labels, owners, blank)
        if spans is None:
            continue
        for k in run:
            got = [spans.get((k, wj)) for wj in range(len(tokens_of[k]["words"]))]
            if any(g is None for g in got):
                continue  # a word with no letters the model knows (digits, symbols): leave it
            score = float(np.mean([p for g in got for p in g[2]]))
            if score < MIN_SCORE:
                continue
            results[k]["words"] = [
                {"text": texts_of[k][wj], "start": round((f0 + g[0]) * STRIDE_SEC, 3), "end": round((f0 + g[1] + 1) * STRIDE_SEC, 3)}
                for wj, g in enumerate(got)
            ]
            results[k]["score"] = round(score, 3)
            results[k]["anchored"] = True
            anchored += 1
    return anchored


def main() -> None:
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    audio_path, phrases_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
    language = LANG_CODES.get(sys.argv[4] if len(sys.argv) > 4 else "ur", "urd")

    import torch
    import uroman
    from transformers import AutoModelForCTC, AutoTokenizer

    samples = load_wav(audio_path)
    with open(phrases_path, encoding="utf-8") as f:
        phrases = json.load(f)

    log("Loading the MMS alignment model")
    device = "cuda" if os.environ.get("UCS_ALIGNER_DEVICE") == "cuda" and torch.cuda.is_available() else "cpu"
    model = AutoModelForCTC.from_pretrained(MODEL_ID).to(device).eval()
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    vocab = tokenizer.get_vocab()
    blank = vocab.get("<blank>", vocab.get("<pad>", tokenizer.pad_token_id if tokenizer.pad_token_id is not None else 0))
    romanizer = uroman.Uroman()

    def word_tokens(word: str):
        """Letters (as model token ids) for one word, via the uroman Latin transliteration."""
        roman = romanizer.romanize_string(word, lcode=language).lower()
        roman = re.sub(r"[^a-z' ]", "", roman).replace(" ", "")
        return [vocab[ch] for ch in roman if ch in vocab]

    texts_of, tokens_of = [], []
    for p in phrases:
        words = str(p.get("text", "")).split()
        texts_of.append(words)
        toks = [word_tokens(w) for w in words]
        tokens_of.append({"words": toks, "flat": [t for ts in toks for t in ts]})

    logp = compute_emissions(samples, model, device)
    if logp is None:
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump([{"ok": False, "score": 0.0, "agree": 0.0, "words": []} for _ in phrases], f)
        return

    per_phrase = [[] for _ in phrases]
    for pi, (window_sec, pad_sec, jitter_seed) in enumerate(PASSES):
        result = align_pass(phrases, tokens_of, logp, blank, window_sec, pad_sec, jitter_seed)
        for i, r in enumerate(result):
            per_phrase[i].append(r)
        log(f"PROGRESS:{70 + int(30 * (pi + 1) / len(PASSES))}")

    results = [combine(per_phrase[i], texts_of[i]) if texts_of[i] else {"ok": False, "score": 0.0, "agree": 0.0, "words": []} for i in range(len(phrases))]
    enforce_order(results, phrases)
    anchored = anchor_rejected(results, texts_of, tokens_of, logp, blank)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False)
    log(f"Aligned {sum(1 for r in results if r['ok'])} of {len(results)} phrases, anchored {anchored}")


if __name__ == "__main__":
    main()
