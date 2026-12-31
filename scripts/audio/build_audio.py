#!/usr/bin/env python3
"""Render or verify the Grand Prix audio bank with NumPy and FFmpeg."""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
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
ENGINE_RPM = {"idle": 3600, "low": 5500, "mid": 9000, "high": 12500, "overrun": 8100, "body": 9000}
MACHINES = ("gearbox", "turbo", "inverter")
BACKGROUND = ("wind", "brakes", "skid", "radio-static")
EFFECTS = ("pit-release", "radio-on", "radio-off", "red-light", "lights-out", "rewind")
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
    rms_db: float | None = None


@dataclass(frozen=True)
class EngineCapture:
    file: str
    start: float
    duration: float
    ridge: tuple[int, int]
    order: float


SWEEP = "v6-sweep.wav"
ENGINES = {
    # Lock to a lower crank-order ridge. The faster firing transients retain their own texture.
    "idle": EngineCapture("v6-idle.wav", .24, 4.65, (61, 74), 1 / 3),
    "low": EngineCapture("v6-low.wav", .48, 4.40, (71, 84), 1 / 3),
    "mid": EngineCapture(SWEEP, 5.35, 1.77, (312, 425), 2 / 3),
    "high": EngineCapture(SWEEP, 7.65, 3.10, (420, 562), 2 / 3),
    "overrun": EngineCapture("v6-coast.wav", 1.67, 3.18, (129, 154), 1 / 3),
    "body": EngineCapture("v6-body.wav", .22, 3.85, (87, 104), 1 / 3),
}
RECORDINGS = {
    "rain": Recording("Heavy_rain_in_Glenshaw,_PA.ogg", 33, 8, "96k", overlap=.25,
                      filters="highpass=f=520,lowpass=f=11600"),
}
# Local Codex Sound masters. Keep a whole number of bars after overlap-add.
RACEDAY = {
    "music-grid": Recording("grid.wav", .10, 38.5, "128k", 2, .5, rms_db=-18.5),
    "music-race": Recording("race.wav", .05, 25 * 240 / 140, "128k", 2, 240 / 140, rms_db=-17.5),
    "music-lights": Recording("lights.wav", 0, 9.80, "128k", 2, rms_db=-19.5),
    "music-finish": Recording("finish.wav", 0, 14.50, "128k", 2, rms_db=-17.5),
    "pit-torque": Recording("wrench.wav", .994, .46, "104k", filters="highpass=f=120,lowpass=f=9500", rms_db=-20.5),
    "pit-socket": Recording("pitwork.wav", .297, .43, "104k", filters="highpass=f=140,lowpass=f=11000", rms_db=-23.5),
    "pit-seat": Recording("pitwork.wav", 2.490, .55, "104k", filters="highpass=f=47,lowpass=f=9000", rms_db=-21.5),
    "carbon": Recording("carbon.wav", .177, .79, "112k", filters="highpass=f=110", rms_db=-21.5),
    "guardrail": Recording("scrape.wav", .123, 1.83, "112k", filters="highpass=f=62", rms_db=-20.5),
    "rotor": Recording("rotor.wav", .51, 6.12, "80k", overlap=.48, filters="highpass=f=52,lowpass=f=7100", rms_db=-20.5),
}
# The final-lap cue is a twenty-bar phrase at 140 BPM. The last half-second
# is a tail. Blend it across the downbeat without losing any of the phrase.
FINISH = {
    "music-last-lap": Recording("last-lap.wav", 0, 20 * 240 / 140 + .36, "128k", 2, .36, rms_db=-17.5),
    "contact": Recording("contact.wav", 5.613, .38, "112k", filters="highpass=f=42,lowpass=f=7200", rms_db=-22.5),
    "sideswipe": Recording("scrub.wav", .214, 1.38, "112k", filters="highpass=f=96,lowpass=f=10800", rms_db=-21.0),
    "shift-up": Recording("transmission.wav", 1.251, .22, "96k", filters="highpass=f=80,lowpass=f=9200", rms_db=-20.5),
    "shift-down": Recording("transmission.wav", 2.086, .27, "96k", filters="highpass=f=65,lowpass=f=9200", rms_db=-20.5),
}
SOUND = {
    "crowd": Recording("crowd.wav", .75, 7.1, "96k", overlap=.36, filters="highpass=f=125,lowpass=f=6500"),
    "tyre-roll": Recording("surface.wav", 1.15, 2.20, "96k", overlap=.22, filters="highpass=f=44,lowpass=f=4800"),
    "gravel": Recording("surface.wav", 4.65, 2.95, "96k", overlap=.24, filters="highpass=f=105,lowpass=f=8200"),
    "grass": Recording("surface.wav", 9.00, 3.35, "96k", overlap=.24, filters="highpass=f=95,lowpass=f=5200"),
    "tyre": Recording("surface.wav", 13.55, 2.80, "96k", overlap=.25,
                      filters="highpass=f=430,lowpass=f=6000", rms_db=-18.5),
    "spray": Recording("wet.wav", 2.65, 4.1, "96k", overlap=.32,
                       filters="highpass=f=260,lowpass=f=11200", rms_db=-18.5),
    "kerb": Recording("effects.wav", .198, .091, "96k", filters="highpass=f=60,lowpass=f=3700"),
    "pit-gun": Recording("effects.wav", 6.222, .31, "104k", filters="highpass=f=110,lowpass=f=8100", rms_db=-20.5),
    "pit-jack": Recording("effects.wav", 9.217, .34, "96k", filters="highpass=f=67,lowpass=f=7800"),
    "drs": Recording("effects.wav", 12.194, .17, "96k", filters="highpass=f=125,lowpass=f=7500"),
    "impact": Recording("crash.wav", .181, 1.14, "104k", filters="highpass=f=45,lowpass=f=9600", rms_db=-20.0),
    "tyre-pickup": Recording("tyre-pickup.wav", .472, .55, "112k", filters="highpass=f=155,lowpass=f=11500"),
}
ENGINE_SAMPLES = {f"engine-{name}" for name in ENGINES}
GT_LOOP = "safety-v8"
GENERATED_SAMPLES = ENGINE_SAMPLES | SOUND.keys() | RACEDAY.keys() | FINISH.keys() | {GT_LOOP}
EXTERNAL_SOURCES = {
    name: f"https://commons.wikimedia.org/wiki/File:{recording.file}" for name, recording in RECORDINGS.items()
}
CLIPS = RECORDINGS | SOUND | RACEDAY | FINISH
LOOPS = ENGINE_SAMPLES | {GT_LOOP} | set(MACHINES) | set(BACKGROUND) | {
    name for name, recording in CLIPS.items() if recording.overlap
}
STEREO = {"wind"} | {name for name, recording in CLIPS.items() if recording.channels == 2}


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
    t = time(7.1)
    low, high = {"wind": (48, 2250), "brakes": (1180, 5050),
                 "skid": (880, 9100), "radio-static": (380, 3300)}[name]
    texture = noise(rng, t, low, high)
    movement = unit(noise(rng, t, .6, 12))
    x = texture * (.52 + .38 * movement)
    if name == "brakes":
        centers = (1960, 2830, 3820)
        singing = sum(a * unit(spectrum_filter(texture, lambda f: resonator(f, center, 11)))
                      for a, center in zip((.25, .16, .075), centers))
        x = .46 * x + singing * (.60 + .36 * unit(noise(rng, t, .7, 37)))
    if name == "skid":
        droplets = rng.random(len(t)) < .016
        transients = spectrum_filter(droplets * rng.standard_normal(len(t)), lambda f: resonator(f, high * .48, .8))
        x = x * .58 + 2.4 * transients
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
    lengths = {"pit-release": .41, "radio-on": .17, "radio-off": .19, "red-light": .22,
               "lights-out": .42, "rewind": .67}
    t = time(lengths[name])
    if name == "pit-release":
        hiss = noise(rng, t, 550, 4700)
        envelope = np.clip((t - .025) / .025, 0, 1) * np.exp(-5.4 * t)
        x = hiss * envelope + .49 * body(t, .007, 103, .061) + .50 * strike(rng, t, .007, .026, 90, 2800)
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
        notes = {"red-light": ((0, 665),), "lights-out": ((0, 882), (.084, 1176))}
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


def master_level(x, rms_db):
    knee, maximum = .49, .78
    target_rms = 10**(rms_db / 20)
    for _ in range(5):
        x *= target_rms / rms(x)
        magnitude = np.abs(x)
        x = np.sign(x) * (np.minimum(magnitude, knee) +
                          (maximum - knee) * np.tanh(np.maximum(0, magnitude - knee) / (maximum - knee)))
    return x


def engine_loop(raw, name, capture):
    anchor = ENGINE_RPM[name] / 20 * capture.order
    x = decode(raw / capture.file, 1, capture.start, capture.duration, "highpass=f=39,lowpass=f=7800")
    x = level_engine(tune_engine(x, capture.ridge, anchor))
    cutoff = 420 if name == "body" else 5000
    x = spectrum_filter(x, lambda f: (1 + .26 / (1 + (f / 270)**2))
                        / np.sqrt(1 + (f / cutoff)**4))
    n = round(.105 * RATE)
    margin = round(3 * RATE / anchor)
    head = x[:n] * np.hanning(n)
    candidates = range(len(x) - margin - n, len(x) - n + 1)
    start = max(candidates, key=lambda offset: np.dot(head, x[offset:offset + n]) /
                max(1e-9, np.linalg.norm(x[offset:offset + n])))
    # Leave room for the encoder's level change and keep the chassis bed beneath the exhaust.
    return master_level(seam(x[:start + n], .105), -15.15 if name == "body" else -13.05)


def gt_loop(raw):
    """Mix the GT's low exhaust and higher induction rasp into one spatial voice."""
    exhaust = decode(raw / "safety-v8.wav", 1, .92, 4.65,
                     "highpass=f=52,highshelf=f=220:g=10,lowpass=f=1100")
    # Keep the settled dyno note. Align the upper order to the 100 Hz
    # exhaust resonance and leave the irregular low pulses intact.
    intake = decode(raw / "gt-intake.wav", 1, 2.18, 2.59, "highpass=f=115,lowpass=f=6200")
    rasp = level_engine(tune_engine(intake, (760, 820), 400))[:len(exhaust)]
    low = level_engine(exhaust)
    voice = .72 * low / rms(low) + .69 * rasp / rms(rasp)
    return master_level(seam(voice, .21), -14.8)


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
            encode(path, effect(rng, name), .72, "96k")


def require_sources(raw, files):
    missing = sorted(file for file in set(files) if not (raw / file).is_file())
    if missing:
        raise ValueError(f"Missing files in {raw}:\n" + "\n".join(missing))


def render_clips(output, raw, recordings):
    for name, recording in recordings.items():
        x = decode(raw / recording.file, recording.channels, recording.start, recording.duration, recording.filters)
        if recording.overlap:
            x = seam(x, recording.overlap, equal_power=True)
        else:
            fades = (.10, .45) if name.startswith("music-") else (.004, .030)
            fade_edges(x, *fades)
        peak = .76 if name.startswith("music-") else .72
        if recording.rms_db is not None:
            x = master_level(x, recording.rms_db)
            peak = None
        encode(output / f"{name}.mp3", x, peak, recording.bitrate)


def render_engines(output, raw):
    require_sources(raw, (capture.file for capture in ENGINES.values()))
    for name, capture in ENGINES.items():
        encode(output / f"engine-{name}.mp3", engine_loop(raw, name, capture), None, "128k")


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
    if path.stem in ENGINE_SAMPLES:
        name = path.stem.removeprefix("engine-")
        hz = ENGINE_RPM[name] / 20 * ENGINES[name].order
        expected_level = -15.6 if name == "body" else -13.5
        n = RATE // 4
        anchors = [ridge_frequency(x[i:i+n], hz * .92, hz * 1.08, n_fft=16384)
                   for i in range(0, len(x) - n + 1, n)]
        pitch = float(np.median(anchors))
        if abs(db(pitch / hz)) > .24 or abs(db(level) - expected_level) > .5:
            raise ValueError(f"{path.name}: expected {hz:.1f} Hz and {expected_level:.1f} dBFS RMS, "
                             f"got {pitch:.1f} Hz and {db(level):.1f} dBFS")
        report += f"  reference {pitch:6.1f} Hz"
    print(report)
    return path.stat().st_size


def verify_attribution(inventory):
    doc = ATTRIBUTION.read_text(encoding="utf-8").split("## Racing audio\n", 1)[-1]
    matches = re.findall(r"^\| \[([\w-]+\.mp3)\]\(audio/([\w-]+\.mp3)\) \| (.+?) \| (.+?) \| ([\d,]+) \|$",
                         doc, re.MULTILINE)
    documented = {}
    for name, target, _description, source, size in matches:
        stem = Path(name).stem
        if (name in documented or name != target
                or ((source == "Original offline synthesis") != (stem in SYNTHETIC))
                or ((source == "OpenAI Sound") != (stem in GENERATED_SAMPLES))):
            raise ValueError(f"Incorrect attribution inventory row for {name}")
        documented[name] = int(size.replace(",", ""))
    if documented != inventory or f"**{sum(inventory.values()):,} bytes**" not in doc:
        raise ValueError(f"{ATTRIBUTION.name}: audio inventory names, sizes or total differ from the bank")
    recorded = {}
    for names, url in re.findall(
            r"^\| (.+?) \| \[.+?\]\((https://.+?)\) \| [^|]+ \| CC[^|]+ \|$",
            doc, re.MULTILINE):
        for name in re.findall(r"`([\w-]+)\.mp3`", names):
            if name in recorded:
                raise ValueError(f"Duplicate external credit for {name}.mp3")
            recorded[name] = unquote(url)
    if recorded != EXTERNAL_SOURCES:
        raise ValueError(f"{ATTRIBUTION.name}: external credits do not match the source recipes")


def verify(output):
    paths = sorted(output.glob("*.mp3"))
    expected = set(SYNTHETIC) | EXTERNAL_SOURCES.keys() | GENERATED_SAMPLES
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
    mode.add_argument("--raw-dir", type=Path, help="rebuild the rain from the local Wikimedia recording")
    mode.add_argument("--finish-dir", type=Path, help="master the last-lap, contact and gearbox cues from Codex Sound WAVs")
    mode.add_argument("--raceday-dir", type=Path, help="master original music, pit, helicopter and impact cues from Codex Sound WAVs")
    mode.add_argument("--engine-dir", type=Path, help="rebuild the engine bank from the original Codex Sound WAVs")
    mode.add_argument("--sound-dir", type=Path, help="rebuild only the Sound effects from local original WAVs")
    parser.add_argument("--output-dir", type=Path, default=OUT, help="alternate output or verification directory")
    args = parser.parse_args()
    if args.verify:
        verify(args.output_dir)
        return
    args.output_dir.mkdir(parents=True, exist_ok=True)
    # Stage and validate the entire selection before replacing any existing stem.
    with tempfile.TemporaryDirectory(prefix=".audio-build-", dir=args.output_dir) as temp:
        staging = Path(temp)
        if args.engine_dir:
            names = ENGINE_SAMPLES
            render_engines(staging, args.engine_dir)
        elif args.raw_dir:
            names = RECORDINGS
            require_sources(args.raw_dir, (clip.file for clip in RECORDINGS.values()))
            render_clips(staging, args.raw_dir, RECORDINGS)
        elif args.finish_dir:
            names = set(FINISH) | {GT_LOOP}
            require_sources(args.finish_dir, ["safety-v8.wav", "gt-intake.wav", *(clip.file for clip in FINISH.values())])
            encode(staging / f"{GT_LOOP}.mp3", gt_loop(args.finish_dir), None, "112k")
            render_clips(staging, args.finish_dir, FINISH)
        elif args.raceday_dir:
            names = RACEDAY
            require_sources(args.raceday_dir, (clip.file for clip in RACEDAY.values()))
            render_clips(staging, args.raceday_dir, RACEDAY)
        elif args.sound_dir:
            names = SOUND
            require_sources(args.sound_dir, (clip.file for clip in SOUND.values()))
            render_clips(staging, args.sound_dir, SOUND)
        else:
            names = SYNTHETIC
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
