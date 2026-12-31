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
| circuits/circuit-turf.webp | [Grass Ground, 1K diffuse](https://polyhaven.com/a/grass_ground), 2.51 m ground scan | Charlotte Baglioni | CC0 1.0 |
| circuits/monza-afternoon.webp | [Evening Road 01 (Pure Sky)](https://polyhaven.com/a/evening_road_01_puresky) | Sergej Majboroda, sky edits by Jarod Guest | CC0 1.0 |
| circuits/spa-clouds.webp | [Kloppenheim 03 (Pure Sky)](https://polyhaven.com/a/kloppenheim_03_puresky) | Greg Zaal, sky edits by Jarod Guest | CC0 1.0 |
| circuits/strip-night.webp | [Kloppenheim 07 (Pure Sky)](https://polyhaven.com/a/kloppenheim_07_puresky) | Greg Zaal, sky edits by Jarod Guest | CC0 1.0 |
| circuits/storm-front.webp | [Overcast Soil (Pure Sky)](https://polyhaven.com/a/overcast_soil_puresky) | Sergej Majboroda, sky edits by Jarod Guest | CC0 1.0 |

[Poly Haven licence](https://polyhaven.com/license) · [CC0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode)

The turf scan and last four sky textures were downloaded on 31 December 2026. The turf is encoded as WebP at quality 83. To rebuild the skies, put the four 4K HDR downloads in one directory with their original names and run `node scripts/pack-skies.mjs <directory>`. The packer encodes the upper hemisphere as cubic radiance. Earlier Poly Haven assets were downloaded on 16 November 2026.

Meshes, team marks, carbon weave, gravel and foliage textures are original procedural work in this repository. The car is inspired by 2025 ground-effect proportions. No team CAD or extracted racing-game models are included.

## Bloodshot scenery and circuit lighting

The new models in `circuits/trackside.glb.gz` come from the original [Bloodshot circuit scene](../../../scripts/bloodshot/trackside.blood). The tree projections in `circuits/woodland.webp` and the canopy depth grids in `circuits/crowns.json` come from [four procedural tree models](../../../scripts/bloodshot/woodland.blood) rendered with Bloodshot on Metal.

The safety car in `safety-gt.glb.gz` combines the project's [original GT shell](../../../scripts/bloodshot/gt-shell.glb.gz) with an original [Bloodshot conversion](../../../scripts/bloodshot/safety-gt.blood). It adds the crew, cockpit, warning lights, wheel details and livery. The six `circuits/*-card.webp` images are [local captures](../../../scripts/bloodshot/circuit-cards.mjs) of the unbranded cars and venues.

The four `circuits/*-light.webp` files contain reflection probes captured from the assembled game environments using the unbranded renderer. The light sources include the panoramas listed above. [Rebuild instructions](../../../scripts/bloodshot/README.md) cover the model pack, vegetation and lighting.

## JGP–26 car GLBs (realism v2)

The editable car is in `scripts/blender/jgp26.blend`. Blender generates the player and grid meshes from project geometry. The bank-mark contours on the endplates and steering wheel were traced from the supplied front-corner frame. The car also includes lettering and sponsor marks observed in the supplied [SF-26 explorer video](https://x.com/reach_vb/status/2096271854193271229). Sponsor names and marks belong to their respective owners. Review images containing video frames are stored separately in `artifacts/vb-car`.

## Racing audio

These audio stems are bundled locally in `src/race/assets/audio/`. No third-party asset request is made during a race.

The rain uses the credited field recording below. The five instrumental cues, transmission shifts, tyre contact, sideswipe, wheel socket, tyre seating, torque, composite fracture, steel scrape and helicopter rotor were generated with OpenAI Sound in Codex. The grid, race and final-lap loops crossfade over measured musical phrases. The final lap runs twenty bars at 140 BPM. Pit and impact samples have trimmed attacks and tails for triggering on the simulation clock.

The engine, crowd, collision, pit tools, kerb, DRS and road-contact effects tagged **OpenAI Sound** were generated in Codex. The mid- and high-load engine loops come from one continuous V6 rev sweep. The clips are tuned to lower crankshaft harmonics at the game's RPM anchors. A separate generated chassis vibration follows engine speed and load beneath the exhaust.

The safety car loop blends two original OpenAI Sound recordings. A filtered exhaust bed supplies the low pulses and a retuned dyno recording adds the intake rasp. The game positions the resulting mono source at the GT and follows its speed into the pits.

The other mechanical and interface effects use offline synthesis.

The engineer voice recordings in `audio/radio/` were generated with OpenAI Sound in Codex from the game's stock radio scripts. These recordings use a light radio bandpass and compression and are encoded as 24 kHz mono MP3s. The mixer adds the carrier noise and key clicks in game.

### External audio sources

| Local file(s) | Source | Author | Licence |
| --- | --- | --- | --- |
| `rain.mp3` | [Heavy rain in Glenshaw, PA](https://commons.wikimedia.org/wiki/File:Heavy_rain_in_Glenshaw,_PA.ogg) | Sage Ross | CC BY-SA 3.0 |

[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

### Rebuild and verify

Install Python 3 with NumPy and FFmpeg with `ffprobe` and `libmp3lame` on your PATH. The default command rebuilds the offline renders. For `--raw-dir`, use the credited rain recording with its Commons filename. For `--raceday-dir`, supply the original Codex Sound WAVs named in `RACEDAY`. For `--finish-dir`, use the four WAVs named in `FINISH` plus `safety-v8.wav` and `gt-intake.wav`. For `--engine-dir` and `--sound-dir`, supply the original Codex Sound WAVs using the filenames in `ENGINES` and `SOUND` in the build script.

```sh
python3 scripts/audio/build_audio.py
python3 scripts/audio/build_audio.py --raw-dir /path/to/originals
python3 scripts/audio/build_audio.py --engine-dir /path/to/engine-wavs
python3 scripts/audio/build_audio.py --sound-dir /path/to/sound-wavs
python3 scripts/audio/build_audio.py --raceday-dir /path/to/raceday-wavs
python3 scripts/audio/build_audio.py --finish-dir /path/to/finish-wavs
python3 scripts/audio/build_audio.py --verify
```

Append `--output-dir /path/to/staging` to render to a separate directory. Each build validates its generated MP3s before replacing the selected files. Verification checks the full bank and this inventory, so update the byte counts when changing an excerpt or encoding settings. The engine RPM labels are the game's playback anchors for the retuned recordings.

The stems listed below are 44.1 kHz MPEG Layer III. The score and wind are stereo. The remaining stems are mono for positioning in the mixer.

| File | Sound | Source | Bytes |
| --- | --- | --- | ---: |
| [brakes.mp3](audio/brakes.mp3) | Carbon-ceramic brake squeal | Original offline synthesis | 84,994 |
| [carbon.mp3](audio/carbon.mp3) | Carbon fibre fracture and scattering fragments | OpenAI Sound | 12,112 |
| [contact.mp3](audio/contact.mp3) | Light wheel-to-wheel contact | OpenAI Sound | 6,260 |
| [crowd.mp3](audio/crowd.mp3) | Trackside grandstand ambience | OpenAI Sound | 81,859 |
| [drs.mp3](audio/drs.mp3) | Rear wing actuator | OpenAI Sound | 2,865 |
| [engine-body.mp3](audio/engine-body.mp3) | Chassis vibration at 9,000 RPM | OpenAI Sound | 38,077 |
| [engine-high.mp3](audio/engine-high.mp3) | Turbo V6 exhaust at 12,500 RPM under load | OpenAI Sound | 57,721 |
| [engine-idle.mp3](audio/engine-idle.mp3) | Turbo V6 idle at 3,600 RPM | OpenAI Sound | 81,963 |
| [engine-low.mp3](audio/engine-low.mp3) | Turbo V6 exhaust at 5,500 RPM under load | OpenAI Sound | 57,721 |
| [engine-mid.mp3](audio/engine-mid.mp3) | Turbo V6 exhaust at 9,000 RPM under load | OpenAI Sound | 33,897 |
| [engine-overrun.mp3](audio/engine-overrun.mp3) | Turbo V6 overrun at 8,100 RPM | OpenAI Sound | 52,287 |
| [gearbox.mp3](audio/gearbox.mp3) | Straight-cut gears | Original offline synthesis | 61,170 |
| [grass.mp3](audio/grass.mp3) | Tyres over grass | OpenAI Sound | 38,287 |
| [gravel.mp3](audio/gravel.mp3) | Tyres in loose aggregate | OpenAI Sound | 33,271 |
| [guardrail.mp3](audio/guardrail.mp3) | Steel barrier contact and grinding | OpenAI Sound | 26,740 |
| [impact.mp3](audio/impact.mp3) | Barrier impact and debris | OpenAI Sound | 14,463 |
| [inverter.mp3](audio/inverter.mp3) | Hybrid inverter and regen | Original offline synthesis | 61,170 |
| [kerb.mp3](audio/kerb.mp3) | Single kerb rib strike | OpenAI Sound | 1,924 |
| [lights-out.mp3](audio/lights-out.mp3) | Lights out | Original offline synthesis | 5,999 |
| [music-finish.mp3](audio/music-finish.mp3) | Parc Fermé · chequered flag | OpenAI Sound | 233,264 |
| [music-grid.mp3](audio/music-grid.mp3) | Formation · grid and lobby | OpenAI Sound | 609,009 |
| [music-last-lap.mp3](audio/music-last-lap.mp3) | One to Go · final lap | OpenAI Sound | 549,659 |
| [music-lights.mp3](audio/music-lights.mp3) | Five Lights · countdown | OpenAI Sound | 158,031 |
| [music-race.mp3](audio/music-race.mp3) | In Pursuit · race and replay | OpenAI Sound | 659,164 |
| [pit-gun.mp3](audio/pit-gun.mp3) | Pneumatic wheel gun | OpenAI Sound | 4,432 |
| [pit-jack.mp3](audio/pit-jack.mp3) | Quick-lift jack and chassis | OpenAI Sound | 5,059 |
| [pit-release.mp3](audio/pit-release.mp3) | Pit release and air hiss | Original offline synthesis | 5,686 |
| [pit-seat.mp3](audio/pit-seat.mp3) | Replacement wheel seated on the hub | OpenAI Sound | 7,567 |
| [pit-socket.mp3](audio/pit-socket.mp3) | Wheel socket disengagement | OpenAI Sound | 5,999 |
| [pit-torque.mp3](audio/pit-torque.mp3) | Final pneumatic torque burst | OpenAI Sound | 6,313 |
| [radio-off.mp3](audio/radio-off.mp3) | Radio key-off | Original offline synthesis | 3,178 |
| [radio-on.mp3](audio/radio-on.mp3) | Radio key-on | Original offline synthesis | 2,865 |
| [radio-static.mp3](audio/radio-static.mp3) | Radio carrier static | Original offline synthesis | 84,994 |
| [rain.mp3](audio/rain.mp3) | Steady rainfall | Heavy rainfall recording (CC BY-SA 3.0) | 93,771 |
| [red-light.mp3](audio/red-light.mp3) | Start gantry | Original offline synthesis | 3,492 |
| [rotor.mp3](audio/rotor.mp3) | Helicopter cabin and rotor loop | OpenAI Sound | 56,991 |
| [rewind.mp3](audio/rewind.mp3) | Replay and flashback rewind | Original offline synthesis | 8,821 |
| [safety-v8.mp3](audio/safety-v8.mp3) | Safety car V8 exhaust and intake | OpenAI Sound | 62,946 |
| [shift-down.mp3](audio/shift-down.mp3) | Sequential gearbox downshift | OpenAI Sound | 4,119 |
| [shift-up.mp3](audio/shift-up.mp3) | Sequential gearbox upshift | OpenAI Sound | 3,492 |
| [sideswipe.mp3](audio/sideswipe.mp3) | Tyre rub and sidepod rattle | OpenAI Sound | 20,157 |
| [skid.mp3](audio/skid.mp3) | Titanium skid-block contact | Original offline synthesis | 84,994 |
| [spray.mp3](audio/spray.mp3) | High-speed tyre spray | OpenAI Sound | 46,124 |
| [turbo.mp3](audio/turbo.mp3) | Turbo spool | Original offline synthesis | 61,170 |
| [tyre-pickup.mp3](audio/tyre-pickup.mp3) | Loose stones flicked off a tyre | OpenAI Sound | 8,820 |
| [tyre-roll.mp3](audio/tyre-roll.mp3) | Slick tyres rolling on dry asphalt | OpenAI Sound | 24,494 |
| [tyre.mp3](audio/tyre.mp3) | Tyre scrub and lockup | OpenAI Sound | 31,390 |
| [wind.mp3](audio/wind.mp3) | Aero and cockpit wind | Original offline synthesis | 113,310 |

The stems listed above total **3,712,091 bytes**. The engineer radio clips add **1,035,828 bytes**.
