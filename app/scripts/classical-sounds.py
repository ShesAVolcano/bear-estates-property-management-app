#!/usr/bin/env python3
"""Renders Bair Bear's sounds as short classical phrases played by real sampled instruments.

The melodies are all public domain (Mozart, Tchaikovsky, Beethoven, Bach), and the instruments come from the
FluidR3 General MIDI soundfont (MIT licence), so the WAV files are free to ship.

Needs: pip install mido; apt install fluidsynth fluid-soundfont-gm; ffmpeg.
Run:   python3 scripts/classical-sounds.py      (writes assets/sounds/*.wav)
"""
import os
import subprocess
import tempfile

import mido

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "sounds")
SF2 = "/usr/share/sounds/sf2/FluidR3_GM.sf2"
RELAXED = 0.8  # tempo factor for the musical phrases (not the tap click)

# General MIDI instruments (0-based program numbers).
VIOLIN, CELLO, PIZZ, HARP, STRINGS, HORN, CELESTA, GLOCK, FLUTE, TIMPANI = 40, 42, 45, 46, 48, 60, 8, 9, 73, 47

N = {}
for octave in range(1, 9):
    for i, name in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]):
        N[f"{name}{octave}"] = 12 * (octave + 1) + i


def render(name, notes, bpm=120, tail=0.6, gain_db=0.0, length=None):
    """notes: (note, start_beat, beats, velocity, program, channel)."""
    if name != "pop":
        bpm *= RELAXED  # every phrase a little slower, so nothing feels rushed
    mid = mido.MidiFile(ticks_per_beat=480)
    track = mido.MidiTrack()
    mid.tracks.append(track)
    track.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm)))
    programs = {}
    for _, _, _, _, prog, ch in notes:
        programs[ch] = prog
    events = []
    for ch, prog in programs.items():
        events.append((0, mido.Message("program_change", program=prog, channel=ch)))
        events.append((0, mido.Message("control_change", control=91, value=70, channel=ch)))  # reverb: a small hall
    for note, start, beats, vel, _, ch in notes:
        n = N[note] if isinstance(note, str) else note
        events.append((int(start * 480), mido.Message("note_on", note=n, velocity=vel, channel=ch)))
        events.append((int((start + beats) * 480), mido.Message("note_off", note=n, velocity=0, channel=ch)))
    events.sort(key=lambda e: (e[0], e[1].type == "note_on"))
    last = 0
    for t, msg in events:
        track.append(msg.copy(time=t - last))
        last = t
    end_beats = max(s + b for _, s, b, _, _, _ in notes)
    seconds = length or end_beats * 60 / bpm + tail
    with tempfile.TemporaryDirectory() as tmp:
        mpath = os.path.join(tmp, "x.mid")
        raw = os.path.join(tmp, "x.wav")
        mid.save(mpath)
        subprocess.run(["fluidsynth", "-ni", "-g", "0.8", "-r", "44100", "-R", "1", "-F", raw, SF2, mpath], check=True, capture_output=True)
        fade = 0.35 if seconds > 0.6 else 0.05
        trimmed = os.path.join(tmp, "t.wav")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", f"silenceremove=start_periods=1:start_threshold=-55dB,atrim=0:{seconds},afade=t=out:st={max(0, seconds - fade)}:d={fade}", "-ac", "1", trimmed],
            check=True,
        )
        # Peak-normalise to -3 dB, then apply the sound's own gain (quiet ones like the button tick go lower).
        probe = subprocess.run(["ffmpeg", "-i", trimmed, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
        peak = float(probe.split("max_volume:")[1].split("dB")[0])
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", trimmed, "-af", f"volume={-3 - peak + gain_db}dB", "-ar", "22050", "-c:a", "pcm_s16le", os.path.join(OUT, f"{name}.wav")],
            check=True,
        )
    print(f"{name}.wav  {seconds:.2f}s")


def melody(pitches, start=0.0, beat=0.5, vel=80, prog=STRINGS, ch=0, last=None):
    out, t = [], start
    for i, p in enumerate(pitches):
        d = last if (last and i == len(pitches) - 1) else beat
        if p:
            out.append((p, t, d * 0.95, vel, prog, ch))
        t += d
    return out


# Money In: a real cash-register "ka-ching" (see cash-register.py), then the opening of Mozart's
# Eine kleine Nachtmusik on strings.
cheer = melody(["G4", None, "D4", "G4", None, "D4", "G4", "D4", "G4", "B4", "D5"], start=0, beat=0.25, vel=96, prog=STRINGS, last=0.8)
cheer += melody(["G3", None, "D3", "G3", None, "D3", "G3", "D3", "G3", "B3", "D4"], start=0, beat=0.25, vel=70, prog=CELLO, ch=1, last=0.8)
render("cheer", cheer, bpm=132, tail=0.5)
subprocess.run(["python3", os.path.join(HERE, "cash-register.py"), os.path.join(OUT, "cheer.wav")], check=True)

# Money Out: the world's tiniest violin, the first notes of Tchaikovsky's Swan Lake theme, very softly.
aww = melody(["F#5", "B4", "C#5", "D5", "E5", "F#5"], beat=0.5, vel=62, prog=VIOLIN, last=1.4)
aww[0] = ("F#5", 0, 1.4, 62, VIOLIN, 0)
aww = [(p, s + (0.9 if i else 0), b, v, pr, ch) for i, (p, s, b, v, pr, ch) in enumerate(aww)]
render("aww", aww, bpm=150, tail=0.4, gain_db=-3)

# A milestone (a new category or project): Beethoven's Ode to Joy, strings and horn.
ode = melody(["E5", "E5", "F5", "G5", "G5", "F5", "E5", "D5"], beat=0.5, vel=88, prog=STRINGS, last=1.0)
ode += melody(["C4", None, None, None, "G3", None, None, "G3"], beat=0.5, vel=60, prog=HORN, ch=1, last=1.0)
render("fanfare", ode, bpm=168, tail=0.5, gain_db=-2)

# First sign-in: the whole first line of Ode to Joy, strings over horn and cello.
welcome = melody(["E5", "E5", "F5", "G5", "G5", "F5", "E5", "D5", "C5", "C5", "D5", "E5"], beat=0.5, vel=88, prog=STRINGS)
welcome += [("E5", 6.0, 0.7, 88, STRINGS, 0), ("D5", 6.5, 0.7, 88, STRINGS, 0), ("D5", 7.25, 1.4, 88, STRINGS, 0)]
welcome += melody(["C4", None, "G3", None, "C4", None, "G3", None, "A3", None, "F3", None, "C4", None, "G3", None], beat=0.5, vel=58, prog=HORN, ch=1)
welcome += melody(["C3", "G2", "A2", "E2", "F2", "C3", "G2"], beat=1.0, vel=52, prog=CELLO, ch=2, last=1.5)
render("welcome", welcome, bpm=168, tail=0.8, gain_db=-2)

# Needs a look: two quiet, warm harp notes. A gentle "hmm", never an alarm.
render("oops", melody(["G4", "E4"], beat=0.5, vel=50, prog=HARP, last=0.8), bpm=150, tail=0.4, gain_db=-8)

# Button press: a short, soft wooden click with a hint of tone (marimba), over in a blink.
render("pop", [("D4", 0, 0.1, 66, 12, 0)], bpm=120, length=0.11, gain_db=-9)

# Document or receipt saved: the opening of Beethoven's Für Elise on piano.
render("page", melody(["E5", "D#5", "E5", "D#5", "E5", "B4", "D5", "C5", "A4"], beat=0.25, vel=58, prog=0, last=0.9), bpm=190, tail=0.5, gain_db=-5)

# Report opened: the melody of Pachelbel's Canon on soft strings, over its cello bass.
canon = melody(["F#5", "E5", "D5", "C#5", "B4", "A4", "B4", "C#5"], beat=0.25, vel=64, prog=STRINGS, last=0.8)
canon += melody(["D3", "A2", "B2", "F#2"], beat=0.5, vel=50, prog=CELLO, ch=1, last=0.8)
render("report", canon, bpm=150, tail=0.4, gain_db=-5)

# Report shared, saved or printed: the start of Bach's Minuet in G on flute.
render("flute", melody(["D5", "G4", "A4", "B4", "C5", "D5", "G4", "G4"], beat=0.25, vel=64, prog=FLUTE, last=0.6), bpm=150, tail=0.4, gain_db=-5)


