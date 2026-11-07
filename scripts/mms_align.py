"""Give known caption text (from Gemini) exact word timings using the MMS forced aligner.

Usage:
    python mms_align.py <audio.wav (16 kHz mono)> <phrases.json> <out.json> [language]

phrases.json  : [{"start": 1.2, "end": 3.4, "text": "آپ کیسے ہیں"}, ...]   (start/end are Gemini's rough times)
out.json      : [{"ok": true, "score": 0.71, "words": [{"text": "آپ", "start": 1.31, "end": 1.52}, ...]}, ...]
                one entry per input phrase, in the same order.

The aligner never rewrites text: it only finds when each word is spoken. Phrases are processed in
~25 second windows (with padding) so one bad stretch cannot throw off the rest of the clip.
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
WINDOW_SEC = 25.0  # phrases whose rough start falls inside this span share one alignment window
PAD_SEC = 3.0  # extra audio on both sides, in case Gemini's rough times are a little early or late
MAX_WINDOW_SEC = 45.0  # hard cap on audio fed to the model at once
MIN_PHRASE_SCORE = 0.22  # average per-letter confidence below this means "do not trust this phrase"
NEG = -1e30

LANG_CODES = {"ur": "urd", "pa": "pan", "pa-Arab": "urd", "pa-Guru": "pan", "hi": "hin", "auto": "urd"}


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

    results = [{"ok": False, "score": 0.0, "words": []} for _ in phrases]
    order = sorted(range(len(phrases)), key=lambda i: float(phrases[i].get("start", 0)))

    # group phrases into alignment windows
    windows = []
    for i in order:
        text = str(phrases[i].get("text", "")).strip()
        if not text:
            continue
        start = float(phrases[i].get("start", 0))
        end = float(phrases[i].get("end", start + 1))
        if windows and start - windows[-1]["first_start"] <= WINDOW_SEC and end - windows[-1]["first_start"] <= MAX_WINDOW_SEC - 2 * PAD_SEC:
            windows[-1]["items"].append(i)
            windows[-1]["last_end"] = max(windows[-1]["last_end"], end)
        else:
            windows.append({"items": [i], "first_start": start, "last_end": end})

    total_sec = len(samples) / SAMPLE_RATE
    for wi, win in enumerate(windows):
        w_start = max(0.0, win["first_start"] - PAD_SEC)
        w_end = min(total_sec, win["last_end"] + PAD_SEC)
        chunk = samples[int(w_start * SAMPLE_RATE): int(w_end * SAMPLE_RATE)]
        if len(chunk) < SAMPLE_RATE // 4:
            continue
        chunk = (chunk - chunk.mean()) / (chunk.std() + 1e-7)
        with torch.inference_mode():
            logits = model(torch.from_numpy(chunk)[None].to(device)).logits[0]
            logp = torch.log_softmax(logits.float(), dim=-1).cpu().numpy()
        frames = logp.shape[0]
        stride = len(chunk) / SAMPLE_RATE / frames

        # one long label sequence for every word in the window, remembering which word owns which labels
        labels, owners = [], []  # owners[k] = (phrase index, word index) for labels[k]
        word_lists = {}
        for i in win["items"]:
            words = str(phrases[i]["text"]).split()
            word_lists[i] = words
            for wj, word in enumerate(words):
                for tok in word_tokens(word):
                    labels.append(tok)
                    owners.append((i, wj))
        if not labels:
            continue
        path = ctc_viterbi(logp, [-1] + labels + [-1], blank)
        if path is None:
            continue

        first_frame, last_frame, best_prob = {}, {}, {}
        for t, s in enumerate(path):
            if s % 2 == 0:
                continue  # blank state
            k = (s - 1) // 2 - 1  # undo the leading wildcard
            if k < 0 or k >= len(labels):
                continue
            first_frame.setdefault(k, t)
            last_frame[k] = t
            p = float(np.exp(logp[t, labels[k]]))
            best_prob[k] = max(best_prob.get(k, 0.0), p)

        # collect per-word spans from their letters
        spans = {}  # (phrase, word) -> [start_frame, end_frame, [probs]]
        for k, owner in enumerate(owners):
            if k not in first_frame:
                continue
            span = spans.setdefault(owner, [first_frame[k], last_frame[k], []])
            span[0] = min(span[0], first_frame[k])
            span[1] = max(span[1], last_frame[k])
            span[2].append(best_prob[k])

        for i in win["items"]:
            words = word_lists[i]
            timed = []
            for wj, word in enumerate(words):
                span = spans.get((i, wj))
                if span:
                    timed.append({"text": word, "start": w_start + span[0] * stride, "end": w_start + (span[1] + 1) * stride, "p": float(np.mean(span[2]))})
                else:
                    timed.append({"text": word, "start": None, "end": None, "p": 0.0})
            known = [w for w in timed if w["start"] is not None]
            if not known:
                continue
            # words with no letters the model knows (digits, symbols): place them in the gap beside a neighbour
            for idx, w in enumerate(timed):
                if w["start"] is None:
                    anchor = next((timed[j] for j in range(idx - 1, -1, -1) if timed[j]["start"] is not None), None)
                    nxt = next((timed[j] for j in range(idx + 1, len(timed)) if timed[j]["start"] is not None), None)
                    if anchor:
                        w["start"], w["end"] = anchor["end"], anchor["end"] + 0.15
                    elif nxt:
                        w["start"], w["end"] = max(0.0, nxt["start"] - 0.15), nxt["start"]
            monotonic = all(timed[j]["start"] <= timed[j + 1]["start"] + 1e-3 for j in range(len(timed) - 1))
            score = float(np.mean([w["p"] for w in known]))
            results[i] = {
                "ok": bool(monotonic and score >= MIN_PHRASE_SCORE),
                "score": round(score, 3),
                "words": [{"text": w["text"], "start": round(w["start"], 3), "end": round(w["end"], 3)} for w in timed],
            }
        log(f"PROGRESS:{int(100 * (wi + 1) / len(windows))}")

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False)
    log(f"Aligned {sum(1 for r in results if r['ok'])} of {len(results)} phrases")


if __name__ == "__main__":
    main()
