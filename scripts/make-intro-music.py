"""Makes public/audio/intro.mp3, the music of the opening splash (original, synthesised here).

Needs numpy and ffmpeg:  py -3.11 scripts/make-intro-music.py
Timed to the splash in src/index.css / SplashIntro.tsx: the clapper shuts at 0.52 s, the title and
progress bar run from 0.6 s to 2.5 s, and the splash is gone at 3.0 s.
"""
import os
import subprocess
import wave

import numpy as np

SR = 48000
LENGTH = 3.4
CLAP = 0.52
N = int(SR * LENGTH)
rng = np.random.default_rng(7)
mix = np.zeros((N, 2))


def add(sound, start, gain=1.0, pan=0.0):
    i = int(start * SR)
    sound = sound[: N - i]
    mix[i : i + len(sound), 0] += sound * gain * np.cos((pan + 1) * np.pi / 4)
    mix[i : i + len(sound), 1] += sound * gain * np.sin((pan + 1) * np.pi / 4)


def times(seconds):
    return np.arange(int(SR * seconds)) / SR


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def band_noise(seconds, low, high):
    n = int(SR * seconds)
    spectrum = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spectrum *= 1 / (1 + (low / np.maximum(f, 1)) ** 4) / (1 + (f / high) ** 4)
    out = np.fft.irfft(spectrum, n)
    return out / np.abs(out).max()


def pluck(midi, seconds=1.8):
    t = times(seconds)
    f = hz(midi)
    # Felt-piano like: few overtones that die quickly, rounded start
    tone = sum(np.sin(2 * np.pi * f * k * t) * np.exp(-t * (1.6 + 1.9 * k)) / k**2.1 for k in range(1, 5))
    return tone * np.sin(np.minimum(t / 0.014, 1) * np.pi / 2) ** 2


def pad(midi, seconds):
    t = times(seconds)
    f = hz(midi)
    tone = sum(np.sin(2 * np.pi * f * d * k * t + k) / k**2 for d in (0.997, 1.0, 1.003) for k in (1, 2, 3))
    return tone / 3 * np.sin(np.minimum(t / 0.45, 1) * np.pi / 2) ** 2 * np.exp(-t * 0.35)


# Quiet breath of air into the clap
t = times(CLAP)
add(band_noise(CLAP, 400, 2600) * (t / CLAP) ** 2.5, 0, 0.035)

# The clapper: a small muted tap with a soft low bloom, felt more than heard
t = times(0.12)
add((band_noise(0.12, 500, 2200) + np.sin(2 * np.pi * 620 * t)) * np.exp(-t * 60) * np.minimum(t / 0.002, 1), CLAP, 0.075)
t = times(1.2)
add(np.sin(2 * np.pi * 55 * t) * np.exp(-t * 3.5) * np.sin(np.minimum(t / 0.03, 1) * np.pi / 2) ** 2, CLAP, 0.20)

# Warm A major 9 pad under the title
for midi, pan in ((45, 0), (52, -0.2), (57, 0.2), (61, -0.4), (64, 0.4), (71, 0.0)):
    add(pad(midi, LENGTH - CLAP + 0.1), CLAP - 0.1, 0.085, pan)

# Slow felt-piano phrase, landing as the progress bar fills
for start, midi, gain, pan in (
    (CLAP, 57, 0.20, -0.1), (CLAP, 64, 0.17, 0.2), (0.98, 69, 0.17, -0.25), (1.44, 71, 0.17, 0.25),
    (1.98, 76, 0.20, 0.0), (1.98, 73, 0.12, 0.3), (1.98, 64, 0.11, -0.3),
):
    add(pluck(midi), start, gain, pan)

# Small room
dry = mix.copy()
for delay, gain in ((0.031, 0.22), (0.047, 0.19), (0.071, 0.16), (0.113, 0.12), (0.173, 0.09), (0.257, 0.08), (0.389, 0.05)):
    d = int(delay * SR)
    mix[d:] += dry[:-d, ::-1] * gain

mix *= np.clip((LENGTH - np.arange(N) / SR) / 0.9, 0, 1)[:, None] ** 1.3
mix *= 0.5 / np.abs(mix).max()

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "public", "audio", "intro.mp3")
os.makedirs(os.path.dirname(out), exist_ok=True)
wav = out[:-4] + ".tmp.wav"
with wave.open(wav, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
try:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav, "-b:a", "160k", "-map_metadata", "-1", out], check=True)
finally:
    os.remove(wav)
print(out, os.path.getsize(out), "bytes")
