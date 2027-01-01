# Bloodshot scenery

The game ships the finished files in [the circuit asset folder](../../src/race/assets/circuits). Building or playing the game needs no graphics authoring tools. These steps rebuild the new scenery from source.

## Build the assets

Run the following from the game root after `npm ci`. The model and tree builds use a configured Bloodshot checkout. These assets were generated on Apple Silicon with Bloodshot revision `aab5d44ef140fdc6da2f0d75898d4f5e3f32561b` and its pinned Blood 0.0.23 compiler. If needed, run `./scripts/bloodshot setup` in the Bloodshot checkout first. The tree render needs Metal. The lighting build uses Playwright Chromium with WebGL2.

```sh
export BLOODSHOT_HOME="$HOME/Documents/tools/bloodshot"
npm run scenery:build
npm run safety:build
npm run woodland:build
npm run lighting:build
npm run cards:build
```

Set `BLOODSHOT_HOME` only if the installation is elsewhere. The [build script](build.mjs) copies a Git snapshot and its packages into `artifacts/bloodshot/<revision>`. For an isolated build, set `BLOODSHOT_BUILD_ROOT` to your scratch directory. The default compiler cache lives in a private temporary folder. To reuse it between builds, set `BLOOD_CACHE_DIR` to a private folder with mode 0700 outside all source checkouts. You can override `BLOOD_BIN`, `BLOOD_STD_STORE`, `BLOOD_CACHE_DIR` and `CLANG_MODULE_CACHE_PATH`. The installed scenes and the rest of the artist's checkout stay untouched.

### Trackside models

[trackside.blood](trackside.blood) uses metres, with Y up. A frame selects one model. Keep the frame order in sync with the names in [build.mjs](build.mjs).

| Frames | Models in order |
| --- | --- |
| 0–4 | Timing bridge, marquee, fabric flag, advertising sail, camera lift |
| 5–9 | Hospitality gallery, Monza tower, Ardennes lodge, resort, neon spire |
| 10–14 | Vertical display, light mast, grass, transporter, estate car |
| 15–18 | Airfield hangar, marshal shelter, boulevard frontage, spectator stand |
| 19–20 | Rooftop plant and lighting, Eau Rouge chalet balconies and windows |
| 21–24 | Garage interior, tyre trolley, solar rack, cooling plant and skylights |
| 25–28 | Lombard villa, airfield tower, Ardennes hotel, Strip theatre |
| 29 | Broadcast helicopter with separate main and tail rotor surfaces |
| 30 | Historical replay car, packed independently in `timing-car.glb.gz` |
| 31–32 | Hospitality suite with a sun deck, garage loading bay and apron |
| 33 | Exposure surfaces for the main and tail rotors in the opening shot |
| 34–35 | Double-sided timing bridge and trackside video wall |

The script verifies the scene, exports each frame as glTF, then [packs](pack.mjs) each scenery model into one indexed primitive in `trackside.glb.gz`. The historical map draws the entire field with instances of its own model and applies team colours only to the painted bodywork. Positions retain floating-point precision. Normals use signed normalized bytes. UVs and linear vertex colours use normalized 16-bit values. The two three-component integer streams have a fourth padding component for alignment. The four normalized `_SURFACE` bytes encode roughness, metalness, emissive intensity divided by eight, and a material ID divided by 255. Surface ID 7 applies the constructor colour to enamel stripes. IDs 8 and 9 follow the main and tail rotor shafts. IDs 10 and 11 select the two sides of the live timing display and ID 12 selects the video feed. Keep each display panel as one quad. The [signal controller](../../src/race/circuit-signals.ts) supplies the leader, lap count, flags, classification, speeds and map without a second scene render. If a print panel's topology changes, update the ID selection in the packer. [Trackside scenery](../../src/race/trackside-scenery.ts) places and animates the models and [venue print](../../src/race/venue-print.ts) draws the panels at runtime.

The helicopter's glass, sill, paint and body panels use the same moulded cross sections. The rotor vertices carry separate surface codes for rotation in the aircraft draw. Inside 40 m the tour camera also draws a four-triangle shutter effect, using the same two angular speeds as the blades. Shared displays skip that pass.

### Safety car

[safety-gt.blood](safety-gt.blood) uses +Z forward and Y up. The three frames export fixed equipment and crew, the vinyl pattern, and a single wheel face. The [packer](pack-safety.mjs) fits the pattern to the body panels of the game's original [GT shell](gt-shell.glb.gz), combines fixed trim by material and shares the rolling assembly across all four wheels. Run `npm run safety:build` to regenerate [the race model](../../src/race/assets/safety-gt.glb.gz). Only this packed model is sent to the browser.

Keep `BeaconL` and `BeaconR` separate, with emitters at the front, rear and roof of the car. The [runtime](../../src/race/safety-car-model.ts) changes the active bank every quarter second using race time. Both banks glow steadily during recall or reduced motion. Check the wheel centres and the spray anchors together when changing the wheelbase. [Car asset tests](../../__test__/car-assets.test.ts) check the contact patches, geometry and beacon layout.

### Trees

[woodland.blood](woodland.blood) grows spruce, oak, pine and poplar trees. Bloodshot renders each from the front, side and above at 1024 × 1024 with 64 samples per pixel. The [atlas packer](pack-woodland.mjs) combines the beauty pass and EXR coverage, then downsamples each view to 512 × 512. The packer also samples the overhead depth passes onto four 11 × 11 grids in `crowns.json`. The [forest renderer](../../src/race/woodland.ts) projects the crowns onto those grids for overhead views. Smaller live feeds reuse every other sample. Track-level cameras draw only the vertical profiles.

### Sky and reflections

If a sky changes, run `node scripts/pack-skies.mjs /path/to/hdrs` before baking lighting. Use the four 4K Pure Sky HDR files listed in the [asset credits](../../src/race/assets/ATTRIBUTION.md), keeping the original filenames. Silverstone uses its existing six-face sky.

Rebuild lighting after changing models, placement, skies or lights. For one venue, use `npm run lighting:build -- spa-francorchamps`. Other IDs are `monza`, `silverstone` and `las-vegas`. [The bake](bake-probes.mjs) opens a local, unbranded copy of the race environment, blocks external requests and waits for the circuit textures. [The capture camera](probe-camera.mjs) samples 256 positions at car height around the lap. A 16 × 16 atlas holds 128 × 64 directional maps with four pixels of padding per side. The shaders recover linear radiance with `8 * rgb³` and blend adjacent views across the start line.

### Race setup images

Run `npm run cards:build` after lighting or livery changes. [The capture script](circuit-cards.mjs) renders the four circuits and both drivers locally in Chromium, checking for WebGL errors before encoding the WebP files. Use `npm run cards:build -- monza driver-a` to regenerate a subset. The standalone menu loads the images. They are excluded from the embedded MCP app.

## Check the result

Run `npm test` and `npm run build`. In **Race setup → Circuit → Graphics**, try **Auto** and **High** in a chase view and from the cockpit. Check the rise at Eau Rouge in rain, the Silverstone Wing, Monza's main straight, and the lights along the Las Vegas Strip. `npm run test:e2e -- e2e/graphics-presets.spec.ts e2e/rain.spec.ts` checks quality persistence and the wet rendering path.

### Measure frame pacing

Use `npm run test:circuits -- auto dry` and `npm run test:circuits -- high wet` on an idle GPU. These runs use a 1920 × 1080 viewport, the game renderer, 22 cars travelling at 65 m/s, and the same stations on every lap. The test measures the chase camera, onboard camera and cockpit separately. After 30 warmup frames per camera it records 240 animation frames by default. Set `PERF_FRAMES` to change the sample count.

Each JSON report in `artifacts/circuit-performance` includes the GPU name, startup time, actual render size, frame rate, 95th and 99th percentile frame times, longest frame and count of frames over 25 ms. Submission time measures how long the CPU spends in the render call. The browser can queue GPU work, so this number alone cannot establish frame rate.

For an A/B run, set `PERF_SOURCE` to a second source tree with dependencies installed and `PERF_OUTPUT` to a separate report folder. Keep the viewport, hardware, weather, frame count and camera script identical. Run the builds sequentially.

```sh
PERF_SOURCE=/path/to/original PERF_OUTPUT=artifacts/before npm run test:circuits -- auto dry
PERF_SOURCE=/path/to/original PERF_OUTPUT=artifacts/before npm run test:circuits -- high wet
PERF_OUTPUT=artifacts/after npm run test:circuits -- auto dry
PERF_OUTPUT=artifacts/after npm run test:circuits -- high wet
npm run compare:circuits -- artifacts/before artifacts/after
```

The comparison checks each of the 24 views independently. It rejects mismatched camera sets, renderers, viewports and frame counts. It flags a drop of more than 0.1 fps, a rise of more than 0.2 ms in 99th-percentile frame time, additional frames over 25 ms or a decrease in render dimensions. Check the machine load and repeat a slow run before drawing conclusions. An unchanged rate at the display refresh limit does not measure spare GPU capacity.

Run `PERF_SAFETY=1 npm run test:circuits -- auto dry` and `PERF_SAFETY=1 npm run test:circuits -- high wet` to test a moving safety car deployment at Monza and Silverstone. Each run records 900 intervals between completed render calls and checks that the camera covers tracking and pit entry without creating shader programs on live draws. These traces use a separate `safety-` filename prefix and do not count towards the 24 standard views.

For the production three-window test on macOS, first run `npm run build`. Then run `PERF_HEADLESS=1 PERF_GPU_LOCKSTEP=1 RACE_CIRCUIT=monza npm run test:performance`, replacing the circuit ID for the other venues. This test waits for all three views to finish on the GPU before advancing. Its throughput can exceed display refresh rate.

### Embedded race

After `npm run build`, measure the production MCP app in its local host. Use a new output name for each run.

```sh
BENCH_CASE=monza-inline,monza-expanded,spa-inline,spa-expanded,vegas-inline,vegas-expanded,drive,lifecycle,silverstone-inline,silverstone-expanded,silverstone-manual,silverstone-wet,silverstone-pit,silverstone-drive-pit,silverstone-cuts \
BENCH_SECONDS=15 BENCH_STILLS=0 BENCH_DRAW_ATTRIBUTION=0 \
node --import tsx scripts/mcp-perf-bench.mjs after
```

Measure the GT with `BENCH_CASE=silverstone-safety,vegas-safety-inline` and the same 15-second settings. The test follows the moving car in daylight and at night, starting on amber and requiring a green signal, an 80 km/h speed reading and a pit lane location. These scenarios require the tracking camera, so leave them out of comparisons to earlier builds without that camera.

To reproduce a late pit kit at Silverstone, run the following diagnostic separately. It releases the equipment download one second into the safety car tracking shot. The test requires both the GT and the wheel crew to be drawn and fails if a live draw creates a shader program between deployment and pit entry. The `deploymentPacing` field includes the camera handoff before the timed tracking shot. Program tracing affects timings, so keep this report outside the comparison folders.

```sh
BENCH_CASE=silverstone-late-pit BENCH_SECONDS=15 BENCH_DRAW_ATTRIBUTION=0 \
node --import tsx scripts/mcp-perf-bench.mjs late-pit
```

For the four stress cases, append `,drive-stress,monza-inline-stress,vegas-expanded-stress,silverstone-inline-stress` to the same `BENCH_CASE` value on both runs. These cases use Chromium's 4× CPU slowdown and a device scale factor of 2. Compare them separately from the normal 1× cases.

Run `npm run compare:mcp -- artifacts/perf-check/before artifacts/perf-check/after` against the base build. The comparison checks each baseline case, reports any new cases separately and compares the smallest drawing buffers sampled during the race and after each resume. It flags a drop of more than 0.1 fps, a p99 increase above 1 ms, more frames over 25 ms or reduced resolution. Older reports with only a maximum frame time can detect the first interval over 25 ms. Repeat a flagged case on an idle machine to distinguish a repeatable stall from scheduling noise.

The lifecycle case checks that a hidden app releases its canvas and GPU resources and that a single canvas returns on resume. To diagnose a hitch, repeat the affected case with `BENCH_PROGRAM_TRACE=1` and inspect `latePrograms` for shaders linked during racing. Keep tracing off for timing runs.
