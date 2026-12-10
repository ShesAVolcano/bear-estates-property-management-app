#!/usr/bin/env python3
"""Puts a cash-register "ka-CHING" in front of a WAV file (used for the Money In sound).

Everything is synthesised here (a lever clunk, the drawer's coin rattle and the register bell), so there
is no recording to license. Run by classical-sounds.py:  python3 scripts/cash-register.py assets/sounds/cheer.wav
"""
import sys
import wave

import numpy as np

SR = 22050
rng = np.random.default_rng(7)


def env(n, decay):
    return np.exp(-np.arange(n) / (SR * decay))


def register() -> np.ndarray:
    out = np.zeros(int(SR * 1.4))

    # "ka": the lever. A short wooden clunk plus a bright mechanical click.
    n = int(SR * 0.06)
    t = np.arange(n) / SR
    out[:n] += 0.55 * np.sin(2 * np.pi * 140 * t) * env(n, 0.018)
    click = rng.standard_normal(n) * env(n, 0.004)
    click = np.convolve(click, np.ones(3) / 3, mode="same")  # take the hiss off
    out[:n] += 0.35 * click

    # The drawer sliding out and coins jingling: a few tiny metal ticks.
    for start in [0.05, 0.075, 0.095, 0.12, 0.14]:
        f = rng.uniform(3200, 5200)
        m = int(SR * 0.05)
        tt = np.arange(m) / SR
        i = int(SR * start)
        out[i : i + m] += 0.12 * np.sin(2 * np.pi * f * tt) * env(m, 0.012)

    # "CHING": the bell, with slightly detuned pairs so it shimmers.
    i = int(SR * 0.11)
    m = len(out) - i
    tt = np.arange(m) / SR
    f0 = 1568.0  # G6
    for ratio, amp, decay in [(1.0, 1.0, 0.55), (2.0, 0.45, 0.35), (2.76, 0.5, 0.3), (4.07, 0.25, 0.2), (5.4, 0.15, 0.12)]:
        for detune in (0.0, 3.5):
            out[i:] += 0.5 * amp * np.sin(2 * np.pi * (f0 * ratio + detune) * tt) * env(m, decay)
    # A soft attack so it rings rather than snaps.
    attack = int(SR * 0.003)
    out[i : i + attack] *= np.linspace(0, 1, attack)
    return out


def main(path):
    with wave.open(path) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1
        music = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768
    bell = register()
    bell *= 0.85 / np.max(np.abs(bell))
    music_peak = np.max(np.abs(music)) or 1.0
    start = int(SR * 0.62)  # the music comes in as the bell fades
    total = np.zeros(max(len(bell), start + len(music)))
    total[: len(bell)] += bell
    total[start : start + len(music)] += music / music_peak * 0.7
    total *= 0.708 / np.max(np.abs(total))  # peak at -3 dB like the other sounds
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((total * 32767).astype(np.int16).tobytes())
    print(f"cheer.wav with cash register  {len(total) / SR:.2f}s")


if __name__ == "__main__":
    main(sys.argv[1])
