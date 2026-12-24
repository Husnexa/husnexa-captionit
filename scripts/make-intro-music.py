"""Makes public/audio/intro.mp3, the music of the opening splash (original, synthesised here).

Needs numpy and ffmpeg:  py -3.11 scripts/make-intro-music.py
Timed to the splash in src/index.css / SplashIntro.tsx: the clapper shuts at 0.52 s, the title and
progress bar run from 0.6 s to 3.4 s, and the splash is gone at 4.0 s.

A short phrase in D with an eastern colour: santoor over a tanpura drone, soft tabla and warm strings.
It climbs while the bar fills and comes home at 2.92 s.
"""
import os
import subprocess
import wave

import numpy as np

SR = 48000
LENGTH = 4.4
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


def santoor(midi, seconds=2.2):
    """Struck strings: each note is a pair of strings a hair apart, bright at first and then mellow."""
    t = times(seconds)
    tone = np.zeros(len(t))
    for detune in (0.9994, 1.0007):
        for k in range(1, 9):
            f = hz(midi) * detune * k * np.sqrt(1 + 0.00012 * k * k)
            if f < 9000:
                tone += np.sin(2 * np.pi * f * t) * np.exp(-t * (1.5 + 1.15 * k)) / k**1.45
    tap = band_noise(0.02, 1500, 5000) * np.linspace(1, 0, int(SR * 0.02)) ** 2
    tone[: len(tap)] += tap * 0.10
    return tone / 2 * np.minimum(t / 0.003, 1)


def strings(midi, seconds, attack=0.35, release=0.45):
    t = times(seconds)
    vibrato = 0.0022 * np.sin(2 * np.pi * 4.8 * t) * np.minimum(t / 0.8, 1)
    phase = 2 * np.pi * hz(midi) * np.cumsum(1 + vibrato) / SR
    tone = sum(np.sin(phase * d * k + k * 1.7) / k**1.9 for d in (0.9975, 1.0, 1.0025) for k in range(1, 6)) / 3
    return tone * np.sin(np.minimum(t / attack, 1) * np.pi / 2) ** 2 * np.clip((seconds - t) / release, 0, 1)


def drone(midi, seconds):
    """Tanpura: overtones that open up one after another."""
    t = times(seconds)
    tone = sum(
        np.sin(2 * np.pi * hz(midi) * k * t) / k**0.95 * np.exp(-((t - 0.09 * k) ** 2) / 0.9) for k in range(1, 11)
    )
    return tone / 3 * np.minimum(t / 0.05, 1)


def tabla_low(seconds=0.7):
    t = times(seconds)
    f = 74 + 34 * np.exp(-t * 16)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6) * np.minimum(t / 0.004, 1)


def tabla_high(seconds=0.35):
    t = times(seconds)
    tone = sum(g * np.sin(2 * np.pi * hz(74) * r * t) * np.exp(-t * d) for r, g, d in ((1, 1, 15), (2.0, 0.55, 20), (3.01, 0.3, 28)))
    return tone * np.minimum(t / 0.002, 1)


# Quiet breath of air into the clap
t = times(CLAP)
add(band_noise(CLAP, 500, 3200) * (t / CLAP) ** 2.5, 0, 0.045)
add(santoor(69), 0.22, 0.10, -0.3)
add(santoor(71), 0.37, 0.12, 0.2)

# The clapper: a small wooden tap with the low tabla under it
t = times(0.12)
add((band_noise(0.12, 600, 2600) + np.sin(2 * np.pi * 660 * t)) * np.exp(-t * 60) * np.minimum(t / 0.002, 1), CLAP, 0.09)

# Drone on Sa and Pa
add(drone(50, 3.6), CLAP, 0.075, -0.25)
add(drone(45, 3.6), CLAP, 0.050, 0.25)

# Strings: D, G over D, A, home to D
BEAT = 0.6
for start, length, notes in (
    (CLAP - 0.05, 1.45, (50, 57, 62, 66)),
    (CLAP + 2 * BEAT, 0.95, (50, 59, 62, 67)),
    (CLAP + 3 * BEAT, 0.95, (45, 57, 64, 69)),
    (CLAP + 4 * BEAT - 0.08, 1.5, (50, 57, 62, 66, 74)),
):
    for i, midi in enumerate(notes):
        add(strings(midi, length), start, 0.062, (i / (len(notes) - 1) - 0.5) * 0.9)

# Santoor melody, half a beat apart, climbing with the progress bar
half = BEAT / 2
for step, midi, gain in ((0, 74, 0.26), (1, 69, 0.15), (2, 76, 0.22), (3, 78, 0.23), (4, 79, 0.24), (5, 78, 0.17), (6, 76, 0.22), (7, 81, 0.24)):
    add(santoor(midi), CLAP + step * half, gain, 0.35 if step % 2 else -0.25)
end = CLAP + 4 * BEAT
for delay, midi, gain in ((-0.07, 76, 0.09), (0, 78, 0.24), (0.015, 74, 0.20), (0.03, 62, 0.20), (0.10, 81, 0.11), (0.20, 86, 0.10)):
    add(santoor(midi), end + delay, gain, (midi - 76) / 30)

# Soft tabla
for beat in (0, 2, 4):
    add(tabla_low(), CLAP + beat * BEAT, 0.26 if beat != 2 else 0.18)
for beat, gain in ((1, 0.06), (1.5, 0.045), (2.5, 0.055), (3, 0.07), (3.5, 0.06), (3.75, 0.05), (4, 0.06)):
    add(tabla_high(), CLAP + beat * BEAT, gain, 0.2)

# Small room
dry = mix.copy()
for delay, gain in ((0.031, 0.22), (0.047, 0.19), (0.071, 0.16), (0.113, 0.12), (0.173, 0.09), (0.257, 0.08), (0.389, 0.05)):
    d = int(delay * SR)
    mix[d:] += dry[:-d, ::-1] * gain

mix *= np.clip((LENGTH - np.arange(N) / SR) / 0.9, 0, 1)[:, None] ** 1.3
mix *= 0.8 / np.abs(mix).max()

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
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav, "-b:a", "192k", "-map_metadata", "-1", out], check=True)
finally:
    os.remove(wav)
print(out, os.path.getsize(out), "bytes")
