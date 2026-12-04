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

The engine loops, crowd, wheel gun, spray and score use the recordings credited below. The excerpts were trimmed, filtered and level-matched. The engine clips were pitch-aligned to the game RPM anchors, and the loops were crossfaded. The adaptations are distributed under the licences listed for their source recordings. The remaining mechanical, surface and interface effects are original offline renders.

### External audio sources

| Local file(s) | Source | Author | Licence |
| --- | --- | --- | --- |
| `engine-idle.mp3` | [Williams-Cosworth FW32 (2010)](https://commons.wikimedia.org/wiki/File:Williams-Cosworth_FW32_(2010).ogg) | Edvvc | CC BY-SA 3.0 |
| `engine-low.mp3` | [McLaren-Honda MP4 4 (1988) driven by Bruno Senna](https://commons.wikimedia.org/wiki/File:McLaren-Honda_MP4_4_(1988)_driven_by_Bruno_Senna.ogg) | Edvvc | CC BY-SA 3.0 |
| `engine-mid.mp3` | [McLaren-Tag MP4 2C (1986)](https://commons.wikimedia.org/wiki/File:McLaren-Tag_MP4_2C_(1986).ogg) | Edvvc | CC BY-SA 3.0 |
| `engine-high.mp3` | [Ferrari F60 (2009)](https://commons.wikimedia.org/wiki/File:Ferrari_F60_(2009).ogg) | Edvvc | CC BY-SA 3.0 |
| `engine-overrun.mp3`, `pop.mp3` | [How the Formula 1 Blown Exhausts Sound Like - F1 2011](https://commons.wikimedia.org/wiki/File:How_the_Formula_1_Blown_Exhausts_Sound_Like_-_F1_2011(480p_H.264-AAC).ogg) | Charles Bonnet | CC BY-SA 3.0 |
| `pit-gun.mp3` | [Pneumatic drill - The Cleveland Pneumatic Tool Company](https://commons.wikimedia.org/wiki/File:Pneumatic_drill_-_The_Cleveland_Pneumatic_Tool_Company.ogg) | ldezem (Freesound) | CC0 1.0 |
| `crowd.mp3` | [F1-Race-Crowd-Applause-Air-Horns](https://commons.wikimedia.org/wiki/File:F1-Race-Crowd-Applause-Air-Horns.wav) | WebbFilmsUK (Freesound) | CC BY 4.0 |
| `spray.mp3` | [Heavy rain in Glenshaw, PA](https://commons.wikimedia.org/wiki/File:Heavy_rain_in_Glenshaw,_PA.ogg) | Sage Ross | CC BY-SA 3.0 |
| `music-grid.mp3` | [Undaunted (ISRC USUAN1400025)](https://commons.wikimedia.org/wiki/File:Undaunted_(ISRC_USUAN1400025).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-lights.mp3` | [Volatile Reaction (ISRC USUAN1400039)](https://commons.wikimedia.org/wiki/File:Volatile_Reaction_(ISRC_USUAN1400039).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-race.mp3` | [Movement Proposition (ISRC USUAN1100778)](https://commons.wikimedia.org/wiki/File:Movement_Proposition_(ISRC_USUAN1100778).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |
| `music-finish.mp3` | [Heroic Age (ISRC USUAN1100848)](https://commons.wikimedia.org/wiki/File:Heroic_Age_(ISRC_USUAN1100848).mp3) | Kevin MacLeod (incompetech.com) | CC BY 3.0 |

[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

### Rebuild and verify

Install Python 3 with NumPy and FFmpeg with `ffprobe` and `libmp3lame` on your PATH. Run the default command to rebuild the 22 original mechanical and interface stems. To rebuild the 13 credited stems, download the **original** files linked above into a separate directory and keep the Commons filenames with underscores. For Heroic Age, the [Incompetech download](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100848) may also be saved as `Heroic_Age_(ISRC_USUAN1100848).mp3`. Incompetech currently distributes that recording under CC BY 4.0.

```sh
python3 scripts/audio/build_audio.py
python3 scripts/audio/build_audio.py --raw-dir /path/to/originals
python3 scripts/audio/build_audio.py --verify
```

Append `--output-dir /path/to/staging` to render to a separate directory. Each build validates its generated MP3s before replacing the selected files. Verification checks the full bank and this inventory, so update the byte counts when changing an excerpt or encoding settings. The engine RPM labels are the game's playback anchors for the retuned recordings.

All files are 44.1 kHz MPEG Layer III. The score, wind, crowd and crash are stereo. The rest are mono for positioning in the mixer.

| File | Sound | Source | Bytes |
| --- | --- | --- | ---: |
| [brakes.mp3](audio/brakes.mp3) | Carbon-ceramic brake squeal | Original offline synthesis | 84,994 |
| [crowd.mp3](audio/crowd.mp3) | Silverstone F1 grandstand crowd | Wikimedia Commons (CC BY 4.0) | 108,294 |
| [drs.mp3](audio/drs.mp3) | DRS activation | Original offline synthesis | 3,805 |
| [engine-high.mp3](audio/engine-high.mp3) | F1 top-end at 12,500 RPM | Ferrari F60 recording (CC BY-SA 3.0) | 64,409 |
| [engine-idle.mp3](audio/engine-idle.mp3) | F1 idle at 3,600 RPM | Williams FW32 recording (CC BY-SA 3.0) | 80,134 |
| [engine-low.mp3](audio/engine-low.mp3) | F1 V6 turbo at 5,500 RPM | McLaren-Honda MP4/4 recording (CC BY-SA 3.0) | 50,146 |
| [engine-mid.mp3](audio/engine-mid.mp3) | F1 V6 turbo at 9,000 RPM | McLaren-TAG MP4/2C recording (CC BY-SA 3.0) | 57,460 |
| [engine-overrun.mp3](audio/engine-overrun.mp3) | F1 off-throttle overrun at 8,100 RPM | 2011 Monza GP recording (CC BY-SA 3.0) | 44,294 |
| [flutter.mp3](audio/flutter.mp3) | Wastegate flutter | Original offline synthesis | 5,999 |
| [gearbox.mp3](audio/gearbox.mp3) | Straight-cut gears | Original offline synthesis | 61,170 |
| [grass.mp3](audio/grass.mp3) | Grass verge | Original offline synthesis | 84,994 |
| [gravel.mp3](audio/gravel.mp3) | Loose aggregate | Original offline synthesis | 84,994 |
| [impact.mp3](audio/impact.mp3) | Carbon tub impact and debris | Original offline synthesis | 20,941 |
| [inverter.mp3](audio/inverter.mp3) | Hybrid inverter and regen | Original offline synthesis | 61,170 |
| [kerb.mp3](audio/kerb.mp3) | Kerb rib and floor rattle | Original offline synthesis | 1,924 |
| [lights-out.mp3](audio/lights-out.mp3) | Lights out | Original offline synthesis | 5,999 |
| [music-finish.mp3](audio/music-finish.mp3) | Checkered flag and podium | Kevin MacLeod — Heroic Age (CC BY 3.0) | 345,277 |
| [music-grid.mp3](audio/music-grid.mp3) | Grid and lobby | Kevin MacLeod — Undaunted (CC BY 3.0) | 746,518 |
| [music-lights.mp3](audio/music-lights.mp3) | Lights-out tension riser | Kevin MacLeod — Volatile Reaction (CC BY 3.0) | 201,081 |
| [music-race.mp3](audio/music-race.mp3) | Race, final lap and replay | Kevin MacLeod — Movement Proposition (CC BY 3.0) | 874,831 |
| [pit-gun.mp3](audio/pit-gun.mp3) | Pneumatic wheel gun | 96 kHz pneumatic drill recording (CC0 1.0) | 7,567 |
| [pit-jack.mp3](audio/pit-jack.mp3) | Jack and chassis | Original offline synthesis | 5,373 |
| [pit-release.mp3](audio/pit-release.mp3) | Pit release and air hiss | Original offline synthesis | 5,686 |
| [pop.mp3](audio/pop.mp3) | Exhaust crackle | 2011 Monza GP recording (CC BY-SA 3.0) | 3,805 |
| [radio-off.mp3](audio/radio-off.mp3) | Radio key-off | Original offline synthesis | 3,178 |
| [radio-on.mp3](audio/radio-on.mp3) | Radio key-on | Original offline synthesis | 2,865 |
| [radio-static.mp3](audio/radio-static.mp3) | Radio carrier static | Original offline synthesis | 84,994 |
| [red-light.mp3](audio/red-light.mp3) | Start gantry | Original offline synthesis | 3,492 |
| [rewind.mp3](audio/rewind.mp3) | Replay and flashback rewind | Original offline synthesis | 8,821 |
| [shift.mp3](audio/shift.mp3) | Cockpit shift cue | Original offline synthesis | 2,238 |
| [skid.mp3](audio/skid.mp3) | Titanium skid-block contact | Original offline synthesis | 84,994 |
| [spray.mp3](audio/spray.mp3) | Wet spray and rain | Heavy rainfall recording (CC BY-SA 3.0) | 93,771 |
| [turbo.mp3](audio/turbo.mp3) | Turbo spool | Original offline synthesis | 61,170 |
| [tyre.mp3](audio/tyre.mp3) | Tyre scrub and lockup | Original offline synthesis | 75,276 |
| [wind.mp3](audio/wind.mp3) | Aero and cockpit wind | Original offline synthesis | 113,310 |

Total compressed audio size **3,544,974 bytes**.
