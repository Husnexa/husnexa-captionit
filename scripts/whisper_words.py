"""Transcribe speech locally and return each recognized word with its timing.

Usage: python whisper_words.py <audio.wav (16 kHz mono)> <out.json> [model] [language]
"""
import json
import os
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel

# Ensure NVIDIA DLL directories are on the Windows DLL search path if installed via pip
if sys.platform == "win32":
    for p in sys.path:
        for sub in ("nvidia/cublas/bin", "nvidia/cudnn/bin"):
            dll_dir = os.path.join(p, sub.replace("/", os.sep))
            if os.path.isdir(dll_dir):
                try:
                    os.add_dll_directory(dll_dir)
                    os.environ["PATH"] = dll_dir + os.pathsep + os.environ.get("PATH", "")
                except Exception:
                    pass

audio_path, out_path = sys.argv[1], sys.argv[2]
model_name = sys.argv[3] if len(sys.argv) > 3 else "tiny"
language = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != "auto" else None
script_prompt = (
    "Transcribe Urdu or Punjabi using Perso-Arabic Shahmukhi script."
    if language == "ur"
    else "Transcribe Hindi using Devanagari script."
    if language == "hi"
    else "Transcribe Punjabi using Gurmukhi script."
    if language == "pa"
    else "Transcribe speech in its natural language and script."
)

# Decode the WAV ourselves so we do not depend on the optional "av" decoder
with wave.open(audio_path) as w:
    samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

# Try GPU (CUDA) first; automatically fall back to CPU if CUDA runtime is missing or out of VRAM
def load_model(name: str):
    if os.environ.get("WHISPER_DEVICE") != "cpu":
        try:
            m = WhisperModel(name, device="cuda", compute_type="int8")
            # Probe with dummy frame to verify CUDA DLLs and VRAM allocation work
            list(m.transcribe(np.zeros(1600, dtype=np.float32))[0])
            return m
        except Exception:
            pass
    return WhisperModel(name, device="cpu", compute_type="int8")

print(f"Loading Whisper {model_name} model", flush=True)
model = load_model(model_name)
def transcribe(use_vad: bool):
    segments, info = model.transcribe(
        samples,
        language=language,
        word_timestamps=True,
        vad_filter=use_vad,
        condition_on_previous_text=False,
        initial_prompt=script_prompt,
    )
    words = []
    last_reported_progress = 0
    for segment in segments:
        for word in segment.words or []:
            text = (word.word or "").strip()
            if text:
                words.append({"text": text, "s": round(word.start, 3), "e": round(word.end, 3)})
        duration = getattr(info, "duration", 0) or 0
        progress = min(100, int(segment.end / duration * 100)) if duration else 0
        if progress >= last_reported_progress + 5:
            print(f"PROGRESS:{progress}", flush=True)
            last_reported_progress = progress
    return words

print("Transcribing audio with word timings", flush=True)
words = transcribe(use_vad=True)
if not words:
    # VAD can mistake singing, music vocals, or quiet speech for background sound.
    print("No words after voice filtering; retrying without the filter", flush=True)
    words = transcribe(use_vad=False)

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(words, f)
print(f"Transcribed {len(words)} words")
