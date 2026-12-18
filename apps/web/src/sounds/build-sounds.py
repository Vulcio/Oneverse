"""Builds the backing band's and the drum grooves' recorded sounds in this folder (issue #738).

  bass/   FreePats "Finger Bass YR" (CC0): FingerBassYR-SFZ+FLAC-20190930.7z from
          github.com/freepats/electric-bass-YR/releases, unpacked.
  piano/  Accurate-Salamander Grand Piano V6.3 by C. Yamauchi, from Alexander Holm's Salamander
          Grand Piano (both CC BY 3.0), as github.com/jlearman/zynthian-salamander-grand keeps it
          (48khz16bit/), checked out.
  drums/  Virtuosity Drums by Versilian Studios and Karoryfer Samples (CC0):
          github.com/sfzinstruments/virtuosity_drums, checked out.

Needs ffmpeg and numpy. Run from anywhere:
  python3 build-sounds.py --bass <unpacked FingerBassYR folder> --piano <zynthian-salamander-grand checkout> --drums <virtuosity_drums checkout>
Each part is built only when its folder is given. See bass/, piano/ and drums/README.md.
"""

import argparse
import os
import subprocess

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RATE = 44100


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def samples(path, channels=1):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", str(channels), "-ar", str(RATE), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


# ---------- bass: one note per MIDI number, E1 (28) to D#2 (39)

BASS_NOTES = ["E", "F", "F#", "G", "G#", "A", "A#", "B", "C", "C#", "D", "D#"]
# Their attacks hold about three times the other notes' noise: the player plays these from the next note.
BASS_LEFT_OUT = {"F#", "A#"}


def bass(folder):
    out = os.path.join(HERE, "bass")
    os.makedirs(out, exist_ok=True)
    finger = os.path.join(folder, "samples", "finger")
    body = {}
    for name in BASS_NOTES:
        a = samples(os.path.join(finger, f"{name}.flac"))
        body[name] = db(np.sqrt(np.mean(a[int(0.1 * RATE) : int(1.0 * RATE)] ** 2)))
    target = min(body[name] for name in BASS_NOTES if name not in BASS_LEFT_OUT)
    for index, name in enumerate(BASS_NOTES):
        if name in BASS_LEFT_OUT:
            continue
        gain = target - body[name]
        ffmpeg("-i", os.path.join(finger, f"{name}.flac"), "-af", f"volume={gain:.2f}dB,atrim=0:2.6,afade=t=out:st=2.1:d=0.5", "-ac", "1", "-ar", str(RATE), "-b:a", "96k", os.path.join(out, f"finger-{28 + index}.mp3"))


# ---------- piano: every third note from A2 (45) to C6 (84), at three of its sixteen velocity layers

PIANO_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
# Soft, a hit, an accent: the layers keep the recording's own loudness (the project calibrated it).
PIANO_LAYERS = ["05", "09", "13"]


def piano(folder):
    out = os.path.join(HERE, "piano")
    os.makedirs(out, exist_ok=True)
    for midi in range(45, 85, 3):
        name = f"{midi:03d}_{PIANO_NAMES[midi % 12]}{midi // 12 - 1}"
        for level, layer in enumerate(PIANO_LAYERS):
            source = os.path.join(folder, "48khz16bit", f"{name}v{layer}.flac")
            ffmpeg("-i", source, "-af", "silenceremove=start_periods=1:start_threshold=-55dB,atrim=0:4,afade=t=out:st=3:d=1", "-ac", "2", "-ar", str(RATE), "-b:a", "96k", os.path.join(out, f"piano-{midi}-{level}.mp3"))


# ---------- drums: <drum>-<level>-<take>.mp3, level 0 soft (ghost notes), 1 a hit, 2 an accent; two takes each

KIT_MICS = [("oh", 1.0), ("room", 0.35)]
# drum: (folder, [names for soft, hit, accent], [two takes each], mics, seconds kept, peak dBFS of its loudest hit)
DRUMS = {
    "kick": ("kick", ["kick_snoff_vl2", "kick_snoff_vl3", "kick_snoff_vl4"], ["_rr1", "_rr2"], [("kickmic", 1.0), ("oh", 0.6), ("room", 0.3)], 0.8, -3),
    "snare": ("snare", ["snare_center_vl12", "snare_center_vl26", "snare_center_vl34"], ["", "+2"], [("snaremic", 0.9), ("oh", 0.8), ("room", 0.3)], 0.8, -4),
    "rim": ("snare", ["snare_crossstick_vl8", "snare_crossstick_vl12", "snare_crossstick_vl16"], ["", "-1"], [("snaremic", 0.9), ("oh", 0.8)], 0.4, -9),
    "hihat": ("hh", ["hh_closed_vl2", "hh_closed_vl3", "hh_closed_vl4"], ["_rr1", "_rr2"], KIT_MICS, 0.4, -11),
    "openHihat": ("hh", ["hh_half_vl2", "hh_half_vl3", "hh_half_vl4"], ["_rr1", "_rr2"], KIT_MICS, 1.0, -11),
    "ride": ("ride", ["ride_ride_vl1", "ride_ride_vl2", "ride_ride_vl3"], ["_rr1", "_rr2"], KIT_MICS, 2.5, -12),
    "crash": ("crash", ["crash_crash_vl1", "crash_crash_vl2", "crash_crash_vl3"], ["_rr1", "_rr2"], KIT_MICS, 3.0, -8),
    "tomHigh": ("htom", ["htom_center_vl6", "htom_center_vl10", "htom_center_vl14"], ["", "+1"], [("oh", 1.0), ("room", 0.4)], 0.9, -6),
    "tomLow": ("ltom", ["ltom_center_vl6", "ltom_center_vl10", "ltom_center_vl14"], ["", "+1"], [("oh", 1.0), ("room", 0.4)], 1.0, -6),
}


def take_name(base, take):
    """A take: a round robin's suffix, or the next velocity layer up or down for a drum recorded without them."""
    if take.startswith(("+", "-")):
        head, layer = base.rsplit("_vl", 1)
        return f"{head}_vl{int(layer) + int(take)}"
    return base + take


def drums(folder):
    out = os.path.join(HERE, "drums")
    os.makedirs(out, exist_ok=True)
    tmp = os.path.join(out, ".mix.wav")
    for drum, (sub, levels, takes, mics, seconds, peak) in DRUMS.items():
        mixed = {}
        for level, base in enumerate(levels):
            for take_index, take in enumerate(takes):
                name = take_name(base, take)
                inputs = []
                for mic, _ in mics:
                    inputs += ["-i", os.path.join(folder, "Samples", mic, sub, f"{mic}_{name}.flac")]
                parts = ";".join(f"[{i}:a]aformat=sample_rates={RATE}:channel_layouts=stereo,volume={gain}[a{i}]" for i, (_, gain) in enumerate(mics))
                chain = f"{parts};{''.join(f'[a{i}]' for i in range(len(mics)))}amix=inputs={len(mics)}:normalize=0:duration=longest,silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:{seconds},afade=t=out:st={seconds * 0.6:.3f}:d={seconds * 0.4:.3f}[o]"
                ffmpeg(*inputs, "-filter_complex", chain, "-map", "[o]", "-c:a", "pcm_f32le", tmp)
                mixed[(level, take_index)] = samples(tmp, 2)
        # The layers keep their tone; the loudest take of the loudest layer sits at the drum's peak, the rest as loud as it on their first 50 ms (the player scales by velocity).
        energy = {key: np.sqrt(np.mean(a[: int(0.05 * RATE) * 2] ** 2)) for key, a in mixed.items()}
        top = max(mixed.values(), key=lambda a: np.max(np.abs(a)))
        scale = 10 ** (peak / 20) / np.max(np.abs(top))
        reference = max(energy.values())
        for (level, take_index), a in mixed.items():
            gain = scale * reference / energy[(level, take_index)]
            data = np.clip(a * gain, -1, 1).astype(np.float32)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-b:a", "112k", os.path.join(out, f"{drum}-{level}-{take_index}.mp3")], input=data.tobytes(), check=True)
    os.remove(tmp)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--bass")
    parser.add_argument("--piano")
    parser.add_argument("--drums")
    args = parser.parse_args()
    if args.bass:
        bass(args.bass)
    if args.piano:
        piano(args.piano)
    if args.drums:
        drums(args.drums)
