#!/usr/bin/env python3
"""Render or verify the Grand Prix audio bank with NumPy and FFmpeg."""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import unquote
import zlib

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "src/race/assets/audio"
RATE = 44100
ATTRIBUTION = OUT.parent / "ATTRIBUTION.md"
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("FFPROBE", "ffprobe")
ENGINE_RPM = {"idle": 3600, "low": 5500, "mid": 9000, "high": 12500, "overrun": 8100}
MACHINES = ("gearbox", "turbo", "inverter")
BACKGROUND = ("tyre", "wind", "gravel", "grass", "brakes", "skid", "radio-static")
EFFECTS = ("kerb", "impact", "pit-jack", "pit-release", "flutter", "radio-on", "radio-off",
           "red-light", "lights-out", "drs", "shift", "rewind")
SYNTHETIC = (*MACHINES, *BACKGROUND, *EFFECTS)


@dataclass(frozen=True)
class Recording:
    file: str
    start: float
    duration: float
    bitrate: str
    channels: int = 1
    overlap: float = 0
    filters: str = ""


@dataclass(frozen=True)
class EngineCapture:
    file: str
    start: float
    duration: float
    ridge: tuple[int, int]
    order: int
    length: float


BLOWN_EXHAUST = "How_the_Formula_1_Blown_Exhausts_Sound_Like_-_F1_2011(480p_H.264-AAC).ogg"
ENGINES = {
    # The ridge is the cleanest source harmonic to track, including on the Ferrari V8.
    "idle": EngineCapture("Williams-Cosworth_FW32_(2010).ogg", .56, 2.40, (132, 170), 1, 5.20),
    "low": EngineCapture("McLaren-Honda_MP4_4_(1988)_driven_by_Bruno_Senna.ogg", 6.14, 1.11, (284, 347), 1, 3.86),
    "mid": EngineCapture("McLaren-Tag_MP4_2C_(1986).ogg", 5.54, 1.04, (430, 522), 1, 4.45),
    "high": EngineCapture("Ferrari_F60_(2009).ogg", 5.94, .94, (906, 1095), 2, 4.62),
    "overrun": EngineCapture(BLOWN_EXHAUST, 5.63, 1.41, (410, 556), 1, 3.50),
}
RECORDINGS = {
    "pop": Recording(BLOWN_EXHAUST, 5.62, .24, "96k", filters="highpass=f=61,lowpass=f=5300"),
    "pit-gun": Recording("Pneumatic_drill_-_The_Cleveland_Pneumatic_Tool_Company.ogg", .005, .56, "104k",
                         filters="highpass=f=100,lowpass=f=7300"),
    "crowd": Recording("F1-Race-Crowd-Applause-Air-Horns.wav", 9.70, 7.0, "128k", 2, .30,
                       "highpass=f=105,lowpass=f=8300"),
    "spray": Recording("Heavy_rain_in_Glenshaw,_PA.ogg", 33, 8, "96k", overlap=.25,
                       filters="highpass=f=520,lowpass=f=11600"),
    "music-grid": Recording("Undaunted_(ISRC_USUAN1400025).mp3", 11.6, 47, "128k", 2, .40),
    "music-lights": Recording("Volatile_Reaction_(ISRC_USUAN1400039).mp3", 14, 12.5, "128k", 2),
    "music-race": Recording("Movement_Proposition_(ISRC_USUAN1100778).mp3", 13.6, 55, "128k", 2, .40),
    "music-finish": Recording("Heroic_Age_(ISRC_USUAN1100848).mp3", 0, 21.5, "128k", 2),
}
REAL = {f"engine-{name}": capture.file for name, capture in ENGINES.items()} | {
    name: recording.file for name, recording in RECORDINGS.items()
}
LOOPS = {f"engine-{name}" for name in ENGINES} | set(MACHINES) | set(BACKGROUND) | {
    name for name, recording in RECORDINGS.items() if recording.overlap
}
STEREO = {"wind", "impact"} | {name for name, recording in RECORDINGS.items() if recording.channels == 2}


def run(*args, **kwargs):
    return subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", *args], check=True, **kwargs)


def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def spectrum_filter(samples, response):
    freq = np.fft.rfftfreq(len(samples), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(samples, axis=0) * response(freq).reshape(
        (-1,) + (1,) * (samples.ndim - 1)), n=len(samples), axis=0)


def noise(rng, t, low, high):
    return spectrum_filter(rng.standard_normal(len(t)), lambda f:
        (1 - np.exp(-(f / low)**3)) / (1 + (f / high)**4)**0.5)


def resonator(f, center, q):
    return 1 / (1 + ((f - center) / (center / q))**2)


def unit(x):
    return x / max(1e-9, float(np.max(np.abs(x))))


def seam(x, seconds=.075, equal_power=False):
    """Overlap-add the tail into the head and keep the splice's phase continuous."""
    n = round(seconds * RATE)
    theta = np.linspace(0, np.pi / 2, n).reshape((-1,) + (1,) * (x.ndim - 1))
    exponent = 1 if equal_power else 2
    return np.concatenate((x[-n:] * np.cos(theta)**exponent + x[:n] * np.sin(theta)**exponent, x[n:-n]))


def machine(rng, name):
    t = time(5.1)
    fundamental, harmonics, air = {
        "gearbox": (900, ((1, .41), (1.5, .15), (2, .16), (2.5, .045)), .24),
        "turbo": (1860, ((1, .20), (1.013, .052), (1.99, .026)), .45),
        "inverter": (1280, ((1, .27), (1.5, .087), (2, .074), (2.97, .024)), .21),
    }[name]
    drift = .08 * np.cumsum(noise(rng, t, 3, 32))
    phase = 2 * np.pi * fundamental * t + drift
    teeth = sum(amplitude * np.sin(phase * harmonic) for harmonic, amplitude in harmonics)
    texture = noise(rng, t, 410 if name == "gearbox" else 980, 4900)
    movement = unit(noise(rng, t, 1.2, 28))
    return seam(teeth * (.79 + .18 * movement) + air * texture)


def background(rng, name):
    t = time(6.275 if name == "tyre" else 7.1)
    low, high = {"tyre": (345, 4940), "wind": (48, 2250), "gravel": (105, 5200),
                 "grass": (250, 3950), "brakes": (1180, 5050),
                 "skid": (880, 9100), "radio-static": (380, 3300)}[name]
    texture = noise(rng, t, low, high)
    movement = unit(noise(rng, t, .6, 12))
    x = texture * (.52 + .38 * movement)
    if name in ("tyre", "brakes"):
        centers = (840, 1430, 2110) if name == "tyre" else (1960, 2830, 3820)
        singing = sum(a * unit(spectrum_filter(texture, lambda f: resonator(f, center, 11)))
                      for a, center in zip((.25, .16, .075), centers))
        x = .46 * x + singing * (.60 + .36 * unit(noise(rng, t, .7, 37)))
    if name in ("gravel", "skid"):
        droplets = rng.random(len(t)) < {"gravel": .029, "skid": .016}[name]
        transients = spectrum_filter(droplets * rng.standard_normal(len(t)), lambda f: resonator(f, high * .48, .8))
        x = x * .58 + 2.4 * transients
    if name == "grass":
        brush = np.maximum(0, unit(noise(rng, t, 3, 43)))**1.25
        x = x * (.41 + brush) + .61 * noise(rng, t, 50, 370) * (.44 + .55 * brush)
    if name == "wind":
        bass = noise(rng, t, 33, 270)
        x = .45 * x + bass * (.80 + .25 * movement)
        stereo = .115 * noise(rng, t, 150, 2800)
        x = np.column_stack((x + stereo, x - stereo))
    return seam(x)


def strike(rng, t, start, duration, low, high):
    decay = np.maximum(0, t - start)
    envelope = np.exp(-decay / duration) * np.clip((t - start) / .0018, 0, 1)
    return noise(rng, t, low, high) * envelope


def body(t, start, hz, decay):
    elapsed = np.maximum(0, t - start)
    return np.sin(2 * np.pi * hz * elapsed) * np.exp(-elapsed / decay)


def effect(rng, name):
    lengths = {"kerb": .088, "impact": 1.25, "pit-jack": .38, "pit-release": .41,
               "flutter": .42, "radio-on": .17, "radio-off": .19, "red-light": .22,
               "lights-out": .42, "drs": .25, "shift": .13, "rewind": .67}
    t = time(lengths[name])
    if name == "kerb":
        x = .72 * body(t, 0, 91, .015) + .24 * body(t, .003, 156, .010)
        x += .69 * strike(rng, t, 0, .009, 90, 1600) + .30 * strike(rng, t, .015, .014, 460, 3100)
    elif name == "impact":
        center = .72 * body(t, 0, 53, .10) + .46 * body(t, 0, 101, .057)
        center += 1.15 * strike(rng, t, 0, .037, 70, 5200) + .57 * strike(rng, t, .032, .10, 670, 8800)
        for beginning in (.10, .145, .227, .31, .49, .63, .77, .92):
            center += (.48 - .39 * beginning) * strike(rng, t, beginning, .013, 500, 9300)
        side = strike(rng, t, .044, .24, 410, 7100) * .28
        x = np.tanh(unit(np.column_stack((center + side, center - np.roll(side, 101)))) * 2.6)
    elif name == "pit-jack":
        x = .73 * body(t, .006, 67, .058) + .67 * strike(rng, t, .008, .041, 67, 1800)
        x += .42 * body(t, .12, 118, .026) + .48 * strike(rng, t, .12, .035, 325, 3600)
    elif name == "pit-release":
        hiss = noise(rng, t, 550, 4700)
        envelope = np.clip((t - .025) / .025, 0, 1) * np.exp(-5.4 * t)
        x = hiss * envelope + .49 * body(t, .007, 103, .061) + .50 * strike(rng, t, .007, .026, 90, 2800)
    elif name == "flutter":
        x = np.zeros_like(t)
        for i, pulse in enumerate((0, .047, .104, .177, .264)):
            x += .72**i * (strike(rng, t, pulse, .021 + .002 * i, 280 - 29 * i, 4200 - i * 570)
                          + .32 * body(t, pulse, 168 - 13 * i, .015))
    elif name.startswith("radio-"):
        hz = 930 if name == "radio-on" else 670
        chirp = np.sin(2 * np.pi * (hz * t - 1490 * t**2)) * np.clip((.056 - t) / .034, 0, 1)
        x = chirp * .31 + .86 * strike(rng, t, 0, .026, 520, 2850)
        x += .23 * strike(rng, t, .061, .010, 490, 3030)
    elif name == "rewind":
        sweep = np.sin(2 * np.pi * (850 * t - 485 * t**2))
        reverse = np.flip(strike(rng, t, .045, .18, 175, 3800))
        x = (.23 * sweep + reverse) * np.sin(np.pi * t / t[-1])**2 + .51 * strike(rng, t, .54, .028, 65, 1380)
    else:
        notes = {"red-light": ((0, 665),), "lights-out": ((0, 882), (.084, 1176)),
                 "drs": ((0, 1070), (.072, 1430)), "shift": ((0, 1640),)}
        x = np.zeros_like(t)
        for start, hz in notes[name]:
            attack = np.clip((t - start) / .008, 0, 1)
            x += attack * (body(t, start, hz, .051) + .14 * body(t, start, hz * 2, .022)
                           + .035 * body(t, start, hz * 3, .015))
    return fade_edges(x, .003, .027)


def fade_edges(x, attack, release):
    for edge, seconds in ((x, attack), (x[::-1], release)):
        n = min(round(seconds * RATE), len(x) // 2)
        ramp = np.sin(np.linspace(0, np.pi / 2, n))**2
        edge[:n] *= ramp.reshape((-1,) + (1,) * (x.ndim - 1))
    return x


def rms(x):
    return float(np.sqrt(np.mean(np.square(x, dtype=np.float64))))


def db(value):
    return 20 * np.log10(max(1e-12, value))


def decode(path, channels, start=None, duration=None, filters=""):
    seek = [] if start is None else ["-ss", str(start)]
    cut = [] if duration is None else ["-t", str(duration)]
    eq = ["-af", filters] if filters else []
    pcm = run("-xerror", "-i", str(path), "-map", "0:a:0", *seek, *cut, *eq, "-ar", str(RATE), "-ac",
              str(channels), "-f", "f32le", "-", stdout=subprocess.PIPE).stdout
    x = np.frombuffer(pcm, dtype="<f4").astype(np.float64).reshape(-1, channels)
    if duration is not None and len(x) < round((duration - .005) * RATE):
        raise ValueError(f"{path.name} ended before the requested excerpt")
    return x[:, 0] if channels == 1 else x


def ridge_frequency(x, low, high, n_fft=8192, rate=RATE):
    spectrum = np.log(np.maximum(1e-12, np.abs(np.fft.rfft(x * np.hanning(len(x)), n_fft))))
    lo, hi = round(low * n_fft / rate), round(high * n_fft / rate)
    i = lo + int(np.argmax(spectrum[lo:hi + 1]))
    a, b, c = spectrum[i - 1:i + 2]
    shift = np.clip(.5 * (a - c) / min(-1e-12, a + c - 2 * b), -.5, .5)
    return float((i + shift) * rate / n_fft)


def tune_engine(x, ridge, target):
    # A continuous speed curve keeps the recorded transients and avoids reversed passages.
    hop = RATE // 100
    half = RATE // 25
    centers = np.arange(0, len(x) + hop, hop)
    padded = np.pad(x, (half, half + hop), mode="reflect")
    frequencies = np.array([ridge_frequency(padded[i:i + 2 * half:4], *ridge, n_fft=4096, rate=RATE / 4)
                            for i in centers])
    speed = np.interp(np.arange(len(x)), centers, frequencies / target)
    positions = np.cumsum(speed)
    return np.interp(np.arange(positions[-1]), positions, x)


def level_engine(x):
    # Preserve the combustion transients while evening out the original microphone pass-by.
    n = round(.055 * RATE)
    starts = np.arange(0, len(x), n)
    power = np.add.reduceat(x * x, starts) / np.minimum(n, len(x) - starts)
    gain = np.clip((np.median(power) / np.maximum(1e-12, power))**.35, .63, 1.58)
    return x * np.interp(np.arange(len(x)), starts + n / 2, gain)


def master_engine(x):
    knee, maximum = .49, .78
    target_rms = 10**(-13.05 / 20)  # Leave room for the encoder's level change.
    for _ in range(5):
        x *= target_rms / rms(x)
        magnitude = np.abs(x)
        x = np.sign(x) * (np.minimum(magnitude, knee) +
                          (maximum - knee) * np.tanh(np.maximum(0, magnitude - knee) / (maximum - knee)))
    return x


def engine_loop(raw, name, capture):
    anchor = ENGINE_RPM[name] / 20
    x = decode(raw / capture.file, 1, capture.start, capture.duration, "highpass=f=47,lowpass=f=8100")
    x = tune_engine(x, capture.ridge, anchor * capture.order)
    if name == "high":
        # Bring the V8 firing harmonic forward while keeping the upper exhaust harmonics.
        x = spectrum_filter(x, lambda f: 1 + .85 * resonator(f, anchor, 3.5)
                            - .33 * resonator(f, anchor * 2, 5) - .45 * resonator(f, anchor * 3, 5))
    if name == "mid":
        x = spectrum_filter(x, lambda f: 1 + .21 * resonator(f, anchor, 3.5) - .30 * resonator(f, anchor / 2, 4))
    if name == "overrun":
        x = spectrum_filter(x, lambda f: 1 + .47 * resonator(f, anchor, 3) - .24 * resonator(f, anchor * .55, 2))
    x = level_engine(x)
    n = round(.095 * RATE)
    margin = round(3 * RATE / anchor)
    head = x[:n] * np.hanning(n)
    candidates = range(len(x) - margin - n, len(x) - n + 1)
    start = max(candidates, key=lambda offset: np.dot(head, x[offset:offset + n]) /
                max(1e-9, np.linalg.norm(x[offset:offset + n])))
    segment = master_engine(seam(x[:start + n], .095))
    return np.tile(segment, max(1, round(capture.length * RATE / len(segment))))


def encode(path, x, peak, bitrate):
    x = x - np.mean(x, axis=0)
    if peak is not None:
        x = unit(x) * peak
    if path.stem in LOOPS:
        # Put the MP3 packet boundary near the splice, at the lowest local sample slope.
        n = round(.005 * RATE)
        edge = np.concatenate((x[-n - 1:], x[:n])).reshape(2 * n + 1, -1)
        slope = np.max(np.abs(np.diff(edge, axis=0)), axis=1)
        amplitude = np.max(np.abs(edge[1:]), axis=1)
        shift = int(np.argmin(slope + .04 * amplitude)) - n
        x = np.roll(x, -shift, axis=0)
    run("-y", "-f", "f32le", "-ar", str(RATE), "-ac", str(1 if x.ndim == 1 else x.shape[1]),
        "-i", "pipe:0", "-map_metadata", "-1", "-codec:a", "libmp3lame", "-b:a", bitrate,
        str(path), input=x.astype("<f4").tobytes())


def render_synthetic(output):
    for name in SYNTHETIC:
        # A stem's seed is stable when another stem is added or reordered.
        rng = np.random.default_rng(zlib.crc32(name.encode(), 20261202))
        path = output / f"{name}.mp3"
        if name in MACHINES:
            encode(path, machine(rng, name), .61, "96k")
        elif name in BACKGROUND:
            encode(path, background(rng, name), .67 if name in ("wind", "brakes") else .73,
                   "128k" if name == "wind" else "96k")
        else:
            encode(path, effect(rng, name), .68 if name == "impact" else .72,
                   "128k" if name == "impact" else "96k")


def render_recordings(output, raw):
    missing = sorted(file for file in set(REAL.values()) if not (raw / file).is_file())
    if missing:
        raise ValueError("Missing original recordings in --raw-dir:\n" + "\n".join(missing))
    for name, capture in ENGINES.items():
        encode(output / f"engine-{name}.mp3", engine_loop(raw, name, capture), None, "112k")
    for name, recording in RECORDINGS.items():
        x = decode(raw / recording.file, recording.channels, recording.start, recording.duration, recording.filters)
        if recording.overlap:
            x = seam(x, recording.overlap, equal_power=True)
        else:
            fades = (.10, .45) if name.startswith("music-") else (.006, .030)
            if name == "pop":
                x *= np.exp(-2.2 * time(recording.duration)[:len(x)] / recording.duration)
                fades = (.004, .062)
            fade_edges(x, *fades)
        encode(output / f"{name}.mp3", x, .76 if name.startswith("music-") else .72, recording.bitrate)


def verify_asset(path):
    probe = subprocess.check_output([FFPROBE, "-v", "error", "-show_entries",
                                     "stream=codec_name,channels,sample_rate", "-of", "json", str(path)])
    channels = 2 if path.stem in STEREO else 1
    expected = {"codec_name": "mp3", "sample_rate": str(RATE), "channels": channels}
    if json.loads(probe).get("streams") != [expected]:
        raise ValueError(f"{path.name}: expected one {channels}-channel {RATE} Hz MP3 stream")
    x = decode(path, channels)
    if not len(x) or not np.isfinite(x).all():
        raise ValueError(f"{path.name}: empty or invalid decoded samples")
    peak, level = float(np.max(np.abs(x))), rms(x)
    if not .007 < level < peak < .90:
        raise ValueError(f"{path.name}: unexpected peak {db(peak):.1f} dBFS or RMS {db(level):.1f} dBFS")
    report = f"{path.name:22} {path.stat().st_size:8,d} bytes  {len(x)/RATE:6.2f}s  RMS {db(level):6.1f} dBFS  peak {db(peak):5.1f} dBFS"
    if path.stem in LOOPS:
        jump = float(np.max(np.abs(x[0] - x[-1])))
        context = round(.045 * RATE)
        sides = np.concatenate((np.diff(x[:context], axis=0), np.diff(x[-context:], axis=0)))
        typical = np.percentile(np.abs(sides), 99)
        edge_change = abs(db(rms(x[:context])) - db(rms(x[-context:])))
        if jump > max(.012, typical * 1.15) or edge_change > 5:
            raise ValueError(f"{path.name}: abrupt loop join ({jump:.4f} vs local p99 {typical:.4f}, {edge_change:.1f} dB)")
        report += f"  join {jump:.4f} / {edge_change:.1f} dB"
    if path.stem.startswith("engine-"):
        name = path.stem.removeprefix("engine-")
        hz = ENGINE_RPM[name] / 20
        # The stabilized reference harmonic can sit under stronger V8 harmonics.
        n = RATE // 4
        anchors = [ridge_frequency(x[i:i+n], hz * .92, hz * 1.08, n_fft=16384)
                   for i in range(0, len(x) - n + 1, n)]
        pitch = float(np.median(anchors))
        if abs(db(pitch / hz)) > .24 or abs(db(level) + 13.5) > .5:
            raise ValueError(f"{path.name}: expected {hz:.1f} Hz and -13.5 dBFS RMS, got {pitch:.1f} Hz and {db(level):.1f} dBFS")
        report += f"  reference {pitch:6.1f} Hz"
    print(report)
    return path.stat().st_size


def verify_attribution(inventory):
    doc = ATTRIBUTION.read_text(encoding="utf-8").split("## Racing audio\n", 1)[-1]
    matches = re.findall(r"^\| \[([\w-]+\.mp3)\]\(audio/([\w-]+\.mp3)\) \| (.+?) \| (.+?) \| ([\d,]+) \|$",
                         doc, re.MULTILINE)
    documented = {}
    for name, target, _description, source, size in matches:
        if name in documented or name != target or ((source == "Original offline synthesis") != (Path(name).stem in SYNTHETIC)):
            raise ValueError(f"Incorrect attribution inventory row for {name}")
        documented[name] = int(size.replace(",", ""))
    if documented != inventory or f"**{sum(inventory.values()):,} bytes**" not in doc:
        raise ValueError(f"{ATTRIBUTION.name}: audio inventory names, sizes or total differ from the bank")
    recorded = {}
    for names, source_file in re.findall(
            r"^\| (.+?) \| \[.+?\]\(https://commons\.wikimedia\.org/wiki/File:(.+?\.(?:mp3|wav|ogg))\) \| [^|]+ \| CC[^|]+ \|$",
            doc, re.MULTILINE):
        for name in re.findall(r"`([\w-]+)\.mp3`", names):
            if name in recorded:
                raise ValueError(f"Duplicate external credit for {name}.mp3")
            recorded[name] = unquote(source_file)
    if recorded != REAL:
        raise ValueError(f"{ATTRIBUTION.name}: external credits do not match the source recipes")


def verify(output):
    paths = sorted(output.glob("*.mp3"))
    expected = set(SYNTHETIC) | REAL.keys()
    present = {path.stem for path in paths}
    if present != expected:
        raise ValueError(f"Audio inventory mismatch. Missing {sorted(expected - present)}, extra {sorted(present - expected)}")
    inventory = {path.name: verify_asset(path) for path in paths}
    total = sum(inventory.values())
    if not 2_000_000 <= total <= 6_000_000:
        raise ValueError(f"Audio bank outside the 2–6 MB target: {total:,} bytes")
    verify_attribution(inventory)
    print(f"PASS: {len(inventory)} MP3s, {total:,} bytes. Decode, levels, loop joins and attribution verified.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify", action="store_true", help="verify the bank and attribution without writing any files")
    mode.add_argument("--raw-dir", type=Path, help="rebuild only the credited assets from local Wikimedia originals")
    parser.add_argument("--output-dir", type=Path, default=OUT, help="alternate output or verification directory")
    args = parser.parse_args()
    if args.verify:
        verify(args.output_dir)
        return
    args.output_dir.mkdir(parents=True, exist_ok=True)
    names = REAL if args.raw_dir else SYNTHETIC
    # Stage and validate the entire selection before replacing any existing stem.
    with tempfile.TemporaryDirectory(prefix=".audio-build-", dir=args.output_dir) as temp:
        staging = Path(temp)
        if args.raw_dir:
            render_recordings(staging, args.raw_dir)
        else:
            render_synthetic(staging)
        for name in sorted(names):
            verify_asset(staging / f"{name}.mp3")
        for path in staging.iterdir():
            path.replace(args.output_dir / path.name)
    print(f"Rendered {len(names)} stems in {args.output_dir}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Audio build: {error}") from None
