# Rendering assets

These files are bundled locally. No third-party asset request is made during a race.

| Local file | Source | Author | Licence |
| --- | --- | --- | --- |
| asphalt-color.jpg | [Asphalt 02, 1K diffuse](https://polyhaven.com/a/asphalt_02) | Rob Tuytel | CC0 1.0 |
| asphalt-normal.jpg | [Asphalt 02, 1K OpenGL normal](https://polyhaven.com/a/asphalt_02) | Rob Tuytel | CC0 1.0 |
| grass-color.jpg | [Aerial Grass Rock, 1K diffuse](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel | CC0 1.0 |
| daylight.hdr | [Kloofendal 48d Partly Cloudy (Pure Sky), 1K HDR](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal; sky edits by Jarod Guest | CC0 1.0 |
| circuits/british-summer.webp and circuits/british-sky-*.webp | [Kloofendal 48d](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) and [Kloofendal 38d](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky), solar-aligned 4K composite | Greg Zaal, sky edits by Jarod Guest | CC0 1.0 |
| circuits/woodland-litter.jpg | [Forest Floor](https://polyhaven.com/a/forest_floor), 2.1 m diffuse scan | eye-candy.xyz | CC0 1.0 |

[Poly Haven licence](https://polyhaven.com/license) · [CC0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode)

Downloaded 16 November 2026 through the public Poly Haven asset API. Meshes, team marks, carbon weave, gravel and foliage textures are original procedural work in this repository. The car is inspired by 2025 ground-effect proportions; it is not a licensed replica of any team's car. No team CAD, extracted racing-game models are included.

## JGP–26 car GLBs (realism v2)

The editable car is in `scripts/blender/jgp26.blend`. Blender generates the player and grid meshes from project geometry. The bank-mark contours on the endplates and steering wheel were traced from the supplied front-corner frame. The car also includes lettering and sponsor marks observed in the supplied [SF-26 explorer video](https://x.com/reach_vb/status/2096271854193271229). Sponsor names and marks belong to their respective owners. Review images containing video frames are stored separately in `artifacts/vb-car`.

## Racing audio

These audio stems are bundled locally in `src/race/assets/audio/`. No third-party asset request is made during a race.

The engine loops use field recordings of real Formula 1 cars in Montreal and at the 2021 Turkish Grand Prix. The recorded passes were trimmed, filtered, level-matched and pitch-aligned to the game's RPM anchors. The engine loops, track rain and score use the credited recordings below. The adaptations are distributed under the licences listed for their source recordings.

The crowd, collision, pit tools, kerb, DRS and road-contact effects tagged **OpenAI Sound** were generated in Codex.

The other mechanical and interface effects use offline synthesis.

### External audio sources

| Local file(s) | Source | Author | Licence |
| --- | --- | --- | --- |
| `engine-idle.mp3`, `engine-low.mp3`, `engine-overrun.mp3` | [Formula F1 Racing.wav](https://freesound.org/people/monkeyman535/sounds/400130/) | monkeyman535 | CC BY 4.0 |
| `engine-mid.mp3`, `engine-high.mp3` | [Formula 1 Turkish GP 2021 - 2](https://commons.wikimedia.org/wiki/File:Formula_1_Turkish_GP_2021_-_2.ogg) | SAİT71 | CC BY-SA 4.0 |
| `rain.mp3` | [Heavy rain in Glenshaw, PA](https://commons.wikimedia.org/wiki/File:Heavy_rain_in_Glenshaw,_PA.ogg) | Sage Ross | CC BY-SA 3.0 |
| `music-grid.mp3` | [Undaunted (ISRC USUAN1400025)](https://commons.wikimedia.org/wiki/File:Undaunted_(ISRC_USUAN1400025).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-lights.mp3` | [Volatile Reaction (ISRC USUAN1400039)](https://commons.wikimedia.org/wiki/File:Volatile_Reaction_(ISRC_USUAN1400039).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-race.mp3` | [Movement Proposition (ISRC USUAN1100778)](https://commons.wikimedia.org/wiki/File:Movement_Proposition_(ISRC_USUAN1100778).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-finish.mp3` | [Heroic Age (ISRC USUAN1100848)](https://commons.wikimedia.org/wiki/File:Heroic_Age_(ISRC_USUAN1100848).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |

[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

### Rebuild and verify

Install Python 3 with NumPy and FFmpeg with `ffprobe` and `libmp3lame` on your PATH. The default command rebuilds the offline renders. For `--raw-dir`, use local copies of the credited rain and score recordings with their Commons filenames. For `--engine-dir`, use the Freesound high-quality preview as `400130_4524389-hq.mp3` and the Commons 240p transcode as `Formula_1_Turkish_GP_2021_-_2.ogg.240p.vp9.webm`. For `--sound-dir`, supply the original Codex Sound WAVs using the filenames in `SOUND` in the build script.

```sh
python3 scripts/audio/build_audio.py
python3 scripts/audio/build_audio.py --raw-dir /path/to/originals
python3 scripts/audio/build_audio.py --engine-dir /path/to/field-recordings
python3 scripts/audio/build_audio.py --sound-dir /path/to/sound-wavs
python3 scripts/audio/build_audio.py --verify
```

Append `--output-dir /path/to/staging` to render to a separate directory. Each build validates its generated MP3s before replacing the selected files. Verification checks the full bank and this inventory, so update the byte counts when changing an excerpt or encoding settings. The engine RPM labels are the game's playback anchors for the retuned recordings.

All files are 44.1 kHz MPEG Layer III. The score and wind are stereo. The remaining stems are mono for positioning in the mixer.

| File | Sound | Source | Bytes |
| --- | --- | --- | ---: |
| [brakes.mp3](audio/brakes.mp3) | Carbon-ceramic brake squeal | Original offline synthesis | 84,994 |
| [crowd.mp3](audio/crowd.mp3) | Trackside grandstand ambience | OpenAI Sound | 81,859 |
| [drs.mp3](audio/drs.mp3) | Rear wing actuator | OpenAI Sound | 2,865 |
| [engine-high.mp3](audio/engine-high.mp3) | Turbo V6 retuned to 12,500 RPM under load | SAİT71 (CC BY-SA 4.0) | 64,408 |
| [engine-idle.mp3](audio/engine-idle.mp3) | Turbo V6 retuned to 3,600 RPM for idle | monkeyman535 (CC BY 4.0) | 55,213 |
| [engine-low.mp3](audio/engine-low.mp3) | Turbo V6 retuned to 5,500 RPM under load | monkeyman535 (CC BY 4.0) | 66,916 |
| [engine-mid.mp3](audio/engine-mid.mp3) | Turbo V6 retuned to 9,000 RPM under load | SAİT71 (CC BY-SA 4.0) | 59,393 |
| [engine-overrun.mp3](audio/engine-overrun.mp3) | Receding turbo V6 retuned to 8,100 RPM for lift-off | monkeyman535 (CC BY 4.0) | 77,365 |
| [gearbox.mp3](audio/gearbox.mp3) | Straight-cut gears | Original offline synthesis | 61,170 |
| [grass.mp3](audio/grass.mp3) | Tyres over grass | OpenAI Sound | 38,287 |
| [gravel.mp3](audio/gravel.mp3) | Tyres in loose aggregate | OpenAI Sound | 33,271 |
| [impact.mp3](audio/impact.mp3) | Barrier impact and debris | OpenAI Sound | 14,463 |
| [inverter.mp3](audio/inverter.mp3) | Hybrid inverter and regen | Original offline synthesis | 61,170 |
| [kerb.mp3](audio/kerb.mp3) | Single kerb rib strike | OpenAI Sound | 1,924 |
| [lights-out.mp3](audio/lights-out.mp3) | Lights out | Original offline synthesis | 5,999 |
| [music-finish.mp3](audio/music-finish.mp3) | Checkered flag and podium | Kevin MacLeod — Heroic Age (CC BY 3.0) | 345,277 |
| [music-grid.mp3](audio/music-grid.mp3) | Grid and lobby | Kevin MacLeod — Undaunted (CC BY 3.0) | 746,518 |
| [music-lights.mp3](audio/music-lights.mp3) | Lights-out tension riser | Kevin MacLeod — Volatile Reaction (CC BY 3.0) | 201,081 |
| [music-race.mp3](audio/music-race.mp3) | Race, final lap and replay | Kevin MacLeod — Movement Proposition (CC BY 3.0) | 874,831 |
| [pit-gun.mp3](audio/pit-gun.mp3) | Pneumatic wheel gun | OpenAI Sound | 4,432 |
| [pit-jack.mp3](audio/pit-jack.mp3) | Quick-lift jack and chassis | OpenAI Sound | 5,059 |
| [pit-release.mp3](audio/pit-release.mp3) | Pit release and air hiss | Original offline synthesis | 5,686 |
| [radio-off.mp3](audio/radio-off.mp3) | Radio key-off | Original offline synthesis | 3,178 |
| [radio-on.mp3](audio/radio-on.mp3) | Radio key-on | Original offline synthesis | 2,865 |
| [radio-static.mp3](audio/radio-static.mp3) | Radio carrier static | Original offline synthesis | 84,994 |
| [rain.mp3](audio/rain.mp3) | Steady rainfall | Heavy rainfall recording (CC BY-SA 3.0) | 93,771 |
| [red-light.mp3](audio/red-light.mp3) | Start gantry | Original offline synthesis | 3,492 |
| [rewind.mp3](audio/rewind.mp3) | Replay and flashback rewind | Original offline synthesis | 8,821 |
| [skid.mp3](audio/skid.mp3) | Titanium skid-block contact | Original offline synthesis | 84,994 |
| [spray.mp3](audio/spray.mp3) | High-speed tyre spray | OpenAI Sound | 46,124 |
| [turbo.mp3](audio/turbo.mp3) | Turbo spool | Original offline synthesis | 61,170 |
| [tyre-pickup.mp3](audio/tyre-pickup.mp3) | Loose stones flicked off a tyre | OpenAI Sound | 8,820 |
| [tyre-roll.mp3](audio/tyre-roll.mp3) | Slick tyres rolling on dry asphalt | OpenAI Sound | 24,494 |
| [tyre.mp3](audio/tyre.mp3) | Tyre scrub and lockup | OpenAI Sound | 31,390 |
| [wind.mp3](audio/wind.mp3) | Aero and cockpit wind | Original offline synthesis | 113,310 |

Total compressed audio size **3,459,604 bytes**.
