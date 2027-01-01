# MCP Grand Prix

An unofficial racing demo for **MCP Apps** and **native MCP Events**, independent of Formula 1 and its teams. Monza, Silverstone and Spa-Francorchamps by day. Las Vegas by night. Built for Ruben Casas ([@Infoxicador](https://x.com/Infoxicador)).

- **Live app:** [https://f1.mcp-events.workers.dev](https://f1.mcp-events.workers.dev)
- **MCP endpoint:** `https://f1.mcp-events.workers.dev/mcp`
- **ChatGPT Directory release:** [Alpic deployment and submission files](deploy/directory/README.md)

Team A races Lewis Hamilton’s **#44 Ferrari**. Team B races George Russell’s **#63 Mercedes**. The other 20 drivers from the 2026 F1 grid start alongside them and compete for the same 22-car classification. Open **Full grid** in the timing tower to follow every driver.

![Monza Day live race broadcast with timing tower, camera switcher, minimap, and telemetry strip](docs/screenshots/hero-monza-broadcast.png)

---

## Developer branding

The default local game and standard deployment use the original grid, sponsor artwork and historical replays. **MCP GP** uses a fictional 22-driver grid, sponsor-free cars and two original simulated replay benchmarks.

| Target | Developer setting |
| --- | --- |
| Local browser and Node server | `VITE_BRANDING_MODE=unbranded npm run dev`. Restart with `VITE_BRANDING_MODE=branded npm run dev` to restore the demo. |
| Local MCP widget | Rebuild with `VITE_BRANDING_MODE=unbranded npm run build` before starting the matching Node server. The widget reads the built assets. |
| Standard standalone build | `VITE_BRANDING_MODE=unbranded npm run build`, then `BRANDING_MODE=unbranded npm start` or `npx wrangler deploy --var BRANDING_MODE:unbranded`. For branded mode, rebuild and deploy with the default settings. |
| ChatGPT Directory | `npm run build:directory` produces `dist-directory/`. Use `CHATGPT_DIRECTORY=1 npm start` for local preview. Deploy with `npx wrangler deploy --env directory`, which builds and binds that output. Point Alpic’s `RACE_MCP_UPSTREAM` at that Worker’s HTTPS `/mcp`. |

`CHATGPT_DIRECTORY=1` locks the fictional series even with a conflicting branding setting. Modes are selected at startup and cannot be switched in the widget or through a link.

## How it works

MCP Grand Prix puts **ChatGPT on the pit wall** as your real-time race strategist while the race runs live inside an interactive 3D MCP App widget (and any synced browser spectators).

```mermaid
flowchart LR
    C[ChatGPT Work / MCP Host] <-->|Streamable HTTP /mcp| W[Cloudflare Worker / Node Server]
    W -->|MCP Apps UI + event_filter| C
    W -->|Signed MCP Event webhooks| C
    C -->|get_grand_prix_strategy_event & submit_grand_prix_radio| W
    A[MCP Pit Wall / Manual Cockpit / Spectator] <-->|30 Hz WebSocket snapshots| R[Authoritative Race Room / Durable Object]
    A -->|Driver question via MCP App sendMessage| C
    W --> R
    R -->|120 Hz vehicle physics, tyres, ERS, fuel, weather, race control| R
```

### Quick start in ChatGPT Work

1. Connect the MCP server at **`https://f1.mcp-events.workers.dev/mcp`** (or rescan the plugin after updates).
2. In a ChatGPT Work chat, prompt:
   > “Use `open_grand_prix` at Monza. Subscribe this chat to `grand_prix.strategy_required` using the exact `event_filter` returned by the tool. Keep the subscription key out of chat text. Use `submit_grand_prix_radio` for driver replies and strategy orders.”
3. The widget opens the **Race setup** modal overlay. Choose your options and click **Accept**—if ChatGPT is already subscribed, updating options in the lobby preserves the active subscription without resetting the room.
4. Once lights go out, setup controls lock and a **Stop race** button appears in both the header bar and the Race menu modal.

---

## Race setup & modes

Open **Race menu** at any time (floating modal overlay; dismiss with `×`, backdrop click, or `Esc` without shifting the race view):

![Race setup modal overlay in the MCP App widget](docs/screenshots/race-setup-modal.png)

| Option | Choices | Notes |
| --- | --- | --- |
| **Mode** | **ChatGPT strategy** (default) | Native MCP Events webhook drives live pit-wall calls. |
| **Circuit** | **Monza · Day** (5.793 km) / **Las Vegas · Night** (6.201 km) / **Silverstone · Day** (5.891 km) / **Spa-Francorchamps · Day** (7.004 km) | Real sourced centrelines, distinct sectors, DRS zones, and pit lanes. |
| **Number of laps** | **5 laps** (default) / **10 laps** | 5-lap strategy sprint or 10-lap full pit-window & fuel-sample battle (3–20 laps via MCP tool). |
| **Who’s driving** | **Autopilot** / **Manual** | **Autopilot** drives the racing line obeying ChatGPT calls; **Manual** puts you in the cockpit with keyboard, gamepad, or touch controls while ChatGPT manages strategy. |
| **Add Multiplayer** | **Team B (Mercedes #63)** | Generates a Team B invitation so a second player can join the same live race with their own ChatGPT strategist. |

### Multiplayer (Team A vs Team B)

Enable **Add Multiplayer** in Race setup and click **Accept**. A persistent **Team B invitation** banner appears at the top of the widget alongside the **Stop race** header control once racing starts:

![Multiplayer Team B invitation banner, Stop race button, and live onboard Ferrari vs Mercedes battle](docs/screenshots/multiplayer-team-b.png)

- Share the invitation with a second player.
- They can either paste it into **Join as Team B with an invitation** inside their widget, or pass `invite` to `open_grand_prix` in their own ChatGPT Work chat and subscribe to `grand_prix.strategy_required` using their returned `event_filter`.
- Both teams race in the same authoritative room with independent telemetry, pit-wall webhooks, radio banners, and driver controls (Autopilot or Manual). If Team B disconnects or leaves, Mercedes stays under game control.

---

## Game mechanics

### 1. Proactive ChatGPT strategy & composable radio calls

The server publishes `grand_prix.strategy_required` webhooks at race start, on lap boundaries, and whenever tyre wear, fuel margin, traffic, damage, weather, or race control changes meaningfully.

![Pinned ChatGPT Radio waveform banner and live Event Log with Strategist and Radio filters and expandable JSON payload](docs/screenshots/chatgpt-radio-event-log.png)

Each webhook carries a rich telemetry **summary** (`compound`, `tyreWear`, `availableSets`, `lapsRemaining`, `gapAheadSeconds`, `gapBehindSeconds`, `chargeKJ`, `marginAboveFuelSampleKg`, `damage`, `pitPhase`, `distanceToPitCommitmentM`, `estimatedRejoinPosition`, `teammateInPitLane`, `flag`, `rain`, `wetness`, `sectorWetness`, `wetGripByCompound`), allowing ChatGPT to act immediately in a single step via `submit_grand_prix_radio`, pull full standings/splits via `get_grand_prix_strategy_event`, or omit `event_id` on either tool to check live telemetry and send proactive mid-race calls at any time.

**Actions:** `hold`, `attack`, `defend`, `harvest`, `save-fuel`, `yield`, `swap`, `swap-back`, `push`, `manage`, `box`, `extend`, `cover`.

**Driver questions.** With autopilot driving, open **Team radio**, type a question such as “Where would we rejoin if we boxed now?”, and press **Send** or Enter. The same input is available in the manual cockpit. In an MCP App host that supports text messages, the widget airs the question and sends it to the current chat with `app.sendMessage`. The prompt includes the room, team and question event ID so the strategist can read the relevant telemetry and reply through `submit_grand_prix_radio`. A reply using that event ID and `action: "hold"` airs on team radio and preserves the current race strategy. Automatic driver questions and questions from the standalone cockpit reach the strategist through the existing strategy webhook.

**Composable overrides:** combine any primary action with orthogonal parameters for realistic multi-part F1 calls:
- `pace`: `push` | `balanced` | `manage` (e.g., `box` + `pace="push"` for an in-lap push)
- `ers`: `deploy` | `balanced` | `harvest`, plus `budget_kj` (up to `4000 kJ`) and `zone` (`attack`, `defend`, `any`)
- `release_attack_if_behind_gt_s`: conditional ERS release from defense to attack once the gap behind opens
- `box` / `box_lap` (`this-lap` | `next-lap`) / `tyre` (`soft`, `medium`, `hard`, `intermediate`, `wet`)
- `sector` (`1`–`3`) for targeted lift-and-coast fuel saving, `laps` (`1`–`3`) order horizon
- `target_car` (3-letter driver code for clean `yield`) and `revisit_condition`

### 2. Tyres, compounds & FIA sporting rules

In the standalone game, use **Quick race** to go straight to the grid or open **Race** to choose starting tyres. The briefing shows the forecast, starting position and estimated laps to 65% wear at a balanced dry pace. You can change the fitted set until the lights come on. The garage returns the previous set to your allocation each time.

- **Five compounds:** `soft`, `medium`, `hard`, `intermediate`, and `wet`, each with distinct peak grip, thermal window, wear curve, and wet-grip crossover characteristics.
- **Finite weekend tyre sets:** Starting allocation is `3 Soft / 2 Medium / 2 Hard / 3 Intermediate / 2 Wet` (minus the fitted starting set). Boxing requires at least one remaining set of the requested compound.
- **Two-compound dry rule:** In dry races (3+ laps), every car must use at least **two distinct dry compounds** or incur a **`+30 s` post-race penalty**.
- **Fuel & FIA sample rule:** Fuel mass affects cornering and acceleration. Races of 10+ laps are tightly fueled around the mandatory **`≥ 1.0 kg` post-race fuel sample** (`+30 s` penalty if short), rewarding targeted sector fuel saving (`save-fuel`).

### 3. Pit stops, double-stacking & crash damage

- **Pit commitment & traffic projection:** Strategy telemetry tracks `distanceToPitCommitmentM`, `estimatedRejoinPosition`, and nearby rejoin traffic so you can time undercuts and overcuts cleanly.
- The **pit limiter** caps speed at 80 km/h. A normal tyre change takes 2.6 seconds. Each garage has a live stop clock and four wheel indicators. The crew can repair the front or rear of the car and will hold it on the jacks if needed. If you see **Hold for traffic** after the wheels are locked, wait for the green release.
- With **Pit Assist** off, steer through the pit opening and follow the distance and braking cues. Cross the box marker straight, within 1.1 m of the centre and at 30 km/h or less. If you miss, continue to the exit on the same tyres.
- In **Drive**, T-cam and chase cut to your crew while the car is stationary. The driving view returns before release. Press **C** to override the cut. Cockpit, nose and reduced-motion views stay with the driver.
- **Collisions & wing damage:** Car-to-car contact and barrier impacts apply panel/wing damage that degrades aero performance and adds up to **`+8.0 s` pit repair time** (`estimatedRepairSeconds`).

A heavy impact near the racing line triggers a local yellow. Check the marshal boards and minimap, lift on approach and wait for the zone to clear before using DRS or deploying battery power.

### 4. Dynamic weather & live Race Control

Open **Open spectator ↗** in a browser during a live race to access the **Race control** panel:

![Live Race Control panel with Safety Car deployed and heavy rain falling on Ferrari 44 T-cam view](docs/screenshots/race-control-rain.png)

- Deploy the **Safety Car** immediately or queue it for the start of the leader’s next lap. The GT has alternating amber lights and its own V8 sound. During deployment, open **More cameras → Safety car** in Watch for a rear tracking shot with GT speed, field limit and distance to release. By default it leads for about a lap, using the pit entrance before the nearest restart line. Choose **Safety car in next lap** for an earlier restart at the next crossing. The lights and map marker turn green on the final approach to pit entry. Broadcast resumes automatically at the restart. Hold position until the restart line, even after the car has entered the pit lane.
- **Full-Course Yellow:** Neutralises the field with speed limits for 30 race seconds (or until cleared).
- **Rain & track wetness:** Switch between **Dry**, **Light**, **Moderate**, and **Heavy** rain. Wetness evolves dynamically with per-sector drying/wetting rates (`sectorWetness`) and compound grip curves so strategists must judge the slick ↔ intermediate ↔ wet crossover themselves.

Every race control change triggers a fresh strategy event for subscribed strategists.

![Tracking the safety car into Maggotts at Silverstone, with the amber lights, field limit, race leader and distance to release](docs/screenshots/safety-car.png)

### 5. Manual cockpit driving

Choose **Manual** under **Who’s driving** in the MCP Race menu—or open `/?drive` in any browser (runs locally at 1× with zero server overhead by default)—to drive the car yourself with keyboard, gamepad, or touch controls while ChatGPT (or the pit wall) calls strategy over the radio:

![Manual driver's-eye cockpit view with steering wheel dash, physical halo, mirrors, MFD, and live telemetry HUD](docs/screenshots/manual-cockpit-drive.png)

![Drive Mode controls and assists menu showing Gearbox, Traction Control, ABS, Dynamic Racing Line, Pit Assist, and keyboard shortcuts](docs/screenshots/manual-cockpit-controls.png)

| Input | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake |
| `A` / `D` | Steer |
| `Space` / `F` | DRS when eligible in a DRS zone |
| `E` / `Q` | Shift up / down with the manual gearbox |
| `1` / `2` | Cycle ERS modes |
| `[` / `]` | Decrease / increase front brake bias |
| `Shift` | ERS Overtake Boost |
| `P` | Pit this lap, or stay out if a stop is already called |
| `T` | Next tyres, also after the stop is called |
| `C` / `B` | Cycle camera / Rear view |
| `V` | Toggle sound |
| `Backspace` / `R` | Rewind four seconds / Quick restart in a local race |
| `G` | Switch Driver Mode (Manual / Autopilot) |
| `Esc` | Cockpit Menu |

Hold the throttle during the start lights to balance launch revs with a keyboard or touch button. An analogue trigger lets you set the revs yourself. An amber chevron warns of a car closing from behind on that side. Two red chevrons mean the car is alongside. **Brake** warns of an imminent rear-end collision.

The timing tower measures the gap at the same point on track. When you join a race in progress or rewind, it shows metres until it has a reference time. The compact tower keeps your car and the nearest rivals visible. A lap invalidated by track limits or a rewind cannot replace your circuit best.

**Driving help** has three settings. Choose one under **Manual** in the race setup, or during a race in the cockpit menu (`Esc`):

- **Easy** (default in ChatGPT): hold the throttle. The car follows the racing line and brakes for corners. Steer to change lane.
- **Some help:** you drive. The car nudges you to the line and brakes if you are much too fast.
- **Full control** (default on the website): no help with steering or braking.

Configurable assists include **Steering & braking help** (`high` / `low` / `off`), **Gearbox** (`auto` / `manual`), **Traction Control** (`off` / `medium` / `full`), **Anti-Lock Brakes (ABS)**, **Dynamic Racing Line**, and **Pit Assist**.

### 6. Broadcast cameras, ChatGPT Radio & Event Log

- **Cameras:** **44 Onboard**, **63 Onboard** (driver’s-eye view with physical halo, rear-view mirrors, live steering-wheel dash, and articulated gloves), **44 T-cam**, **63 T-cam**, **Broadcast** (stabilised auto-director), **Aerial**, **Side**, **Chase**, **Pits**, **Sphere / The Strip** (Las Vegas), **The Wing / Maggotts** (Silverstone), **Eau Rouge / Pouhon / Fan Zone / Weather Radar** (Spa), and **Showroom** (Colour / Clay / Wireframe turntable).
- After the flag, choose **Instant replay** in Drive or **Replay the battle** in Watch. **Race finish** follows the classified winner across the line, including drivers from the wider field. **Latest** shows the final seconds of the session. **Highlight** returns to the featured incident. Use the markers to jump to a pass, pit stop, impact or finish. Pause, scrub, step with the arrow keys, or change speed from 0.25× to 2×. **Director** follows the action automatically. You can switch to the cable, aerial, trackside, pit or driver cameras at any point.
- **Sound** and **Music** have separate controls. Each camera has its own engine and road mix. Listen for the ignition cut on upshifts, the rev match on downshifts, and distinct sounds for light contact, a sustained scrape and broken carbon. The original score changes between the grid, lights, race, last lap and finish. Wheel guns, seating, torque and release follow the service clock.
- **ChatGPT Radio:** Pinned radio banner inside the race feed with car number, team waveform, progressive transcript, and optional browser speech readout when audio is unmuted.
- **Event Log:** Open by default below the broadcast with filter pills (**All**, **Strategist**, **Radio**), unread counter / jump-to-latest button, preserved scroll position, and expandable formatted JSON payloads with one-click copy.

![Las Vegas Night floodlit street circuit broadcast with Strip hotels, 22-car pack, and Sphere / The Strip cameras](docs/screenshots/las-vegas-night.png)

![Interactive 3D Showroom explorer showing the custom Ferrari 44 model with Colour, Clay, and Wireframe finishes](docs/screenshots/showroom-ferrari.png)

---

## MCP endpoint reference

Endpoint: `POST /mcp` (Streamable HTTP + native MCP Events JSON-RPC).

- **Events:** `events/list`, `events/subscribe`, `events/unsubscribe` (`grand_prix.strategy_required`, webhook delivery with HMAC verification)
- **Tools:**
  - `open_grand_prix` — Open the widget to create a strategy race (`circuit`, `laps`, `driver`, `multiplayer`) or pass an `invite` to join Team B or watch live
  - `list_grand_prix_replays` — Find historical races and their IDs using `year` or `query`
  - `open_grand_prix_replay` — Open historical playback in chat or choose `mode: "benchmark"` for pit-strategy decisions
  - `get_grand_prix_strategy_event` — Read telemetry for a pending `event_id` or pull fresh live mid-race telemetry
  - `submit_grand_prix_radio` — Submit a composable radio order or reply to a driver question

The widget configures a lobby and stops a practice race over `POST /api/rooms/:id/strategy-configure` and `POST /api/rooms/:id/strategy-stop` using its private strategy seat key. Public mock-room telemetry is available at `GET /api/rooms/:id/status`.

### MCP Apps endpoint

Connect a standard MCP Apps host to [`POST /mcp/app`](https://f1.mcp-events.workers.dev/mcp/app) for the pit wall, strategy practice rooms, and historical replays. The endpoint is public, accepts cross-origin requests, and supports Streamable HTTP clients using `2025-03-26`, `2025-06-18`, or `2026-07-28`. It exposes live telemetry and team radio on demand and has no event subscriptions. Use `/mcp` or `/mcp/sep-events` for pit-strategy benchmarks.

### Realtime endpoint: talk to your race engineer

`POST /mcp/realtime` uses the experimental [MCP `realtime` extension](https://github.com/infoxicator/mcp-ext-realtime) instead of events. You drive, and ChatGPT Voice is your race engineer. It gets your view of the track as video, and the state of your car twice a second: position, gaps, tyres, fuel, battery, pit options, weather, flags, damage and the most urgent calls.

ChatGPT has no `realtime` support, so this uses the Chrome extension from that repository. Voice takes one video and no text, so the extension draws the telemetry next to the race view. Load `extensions/chatgpt-channels-polyfill` in `chrome://extensions`, and refresh chatgpt.com.

**Drive inside ChatGPT** (needs a deployed Worker):

1. Deploy a preview with `npm run build && npx wrangler deploy --env realtime`.
2. In ChatGPT developer mode, add `https://f1-realtime-preview.<your-subdomain>.workers.dev/mcp/realtime` as an MCP server without authentication.
3. Ask ChatGPT to open a Grand Prix for you to drive.
4. **MCP Channels** at the bottom right shows that the app asks for a connection. Click **Attach**.
5. In the same panel, tick **Let ChatGPT speak first**. This is needed once.
6. Start **Voice**, and ask anything while you drive. When you start a race, the app sends ChatGPT a message that makes it your race engineer.

**Drive in a window next to ChatGPT:** run `npm run chatgpt`, and follow the steps that it prints. Use the `/?drive&online` link. The plain `/?drive` link runs in the browser only, so nothing can connect to it.

**To pit:** press `P`, or the **Pit** button, before the pit entry. The card at the top right shows the distance, the next tyres and how to stay out (`P` again). `T` changes the tyres. The car turns in by itself. While Voice is your engineer, the automatic engineer is quiet, so a stop needs your `P` or a radio order from ChatGPT.

**The instructions:** when a race starts, the MCP App sends them as a chat message (`ui/message`). If the chat refuses it, or you drive in a separate window, the extension gives them to Voice instead.

**When it speaks first:** ChatGPT Voice never starts to talk by itself. So the game sends short `RACE UPDATE` messages into the chat, and Voice answers them out loud: at the start, after each lap, for safety cars, flags, damage, wrong or worn tyres, lost and gained places, close fights, stops and the finish. It sends one at most every 22 seconds, or 6 for urgent news. The finish comes at once. The extension waits until nobody is talking, and drops an update that is too old. The words are in [engineer-prompts.ts](src/race/engineer-prompts.ts).

How it works:

- The video and the telemetry go straight from the race page to ChatGPT's page over WebRTC. The server only passes on the offer and the answer, so this also runs on Cloudflare Workers.
- A race in chat gives the extension its own seat. In a separate window, the endpoint finds the newest race that is driven from the same network address. On a shared network, that can be somebody else's race.
- Open the race before you attach, and attach again after you reload it. Keep it visible: a hidden race sends no new data, and tells the engineer so.
- To connect across networks that block direct connections, set the Worker secrets `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` from a Cloudflare TURN key: `npx wrangler secret put CF_TURN_KEY_ID --env realtime`.
- When you drive, Voice takes the engineer's seat: the automatic engineer is quiet, and the cockpit shows **Engineer connected**. On autopilot, the automatic engineer keeps running the car, and the telemetry says who drives and what the last order was. You can switch during a race.
- ChatGPT answers when you speak, and does not call you by itself.
- The Worker has this endpoint only when `REALTIME` is `1`. `vendor/` has the `realtime` library, which is not on npm yet.

### SEP-3415 Events endpoint

Independent MCP `2026-07-28` clients can use `POST /mcp/sep-events` for the [MCP Events extension](https://github.com/modelcontextprotocol/ext-events/blob/main/specification/beta/events/events.mdx). ChatGPT continues to use `POST /mcp` and its existing subscription flow.

1. Configure `Authorization: Bearer <SEP_EVENTS_AUTH_TOKEN>` once in your MCP client. Discover `io.modelcontextprotocol/events` and call `open_grand_prix`. The result includes `{room, team}` in `structuredContent.event_filter`.
2. Send `events/subscribe` with that filter, the same bearer token, and `delivery: {mode: "webhook", url, secret}`. Set `Mcp-Name` to `grand_prix.strategy_required` on subscribe and unsubscribe. The endpoint verifies the callback with a signed challenge. Each seat has one callback at a time.
3. Start the race in the widget. Keep the same bearer token for telemetry, radio calls, refresh before `refreshBefore`, and unsubscribe. For a new race, use its new filter. Strategy events are live and have `cursor: null`.

Set the Worker secret `SEP_EVENTS_AUTH_TOKEN` to 32 random bytes encoded in lowercase hexadecimal to enable the route. The token grants access to SEP races until you rotate it. The Worker delivers signed webhooks directly to the client's public HTTPS callback. It checks the receiver with a signed challenge, resolves and checks public addresses on every attempt, and uses Cloudflare's public-only `fetch` transport with redirects disabled.

---

## Run locally

Requires **Node.js 22+**.

```sh
git clone https://github.com/infoxicator/mcp-events-grand-prix.git
cd mcp-events-grand-prix
npm ci
```

### Local MCP App + Host (recommended for testing the widget)

```sh
npm run demo:mcp
# Game & MCP endpoint: http://127.0.0.1:5277/mcp
# Local MCP host UI:   http://127.0.0.1:5278/
# Sandbox iframe:      http://127.0.0.1:5279/
```

The local preview builds into `dist-mcp-host/`. For a Directory preview, run `npm run build:directory` and launch the host with `CHATGPT_DIRECTORY=1` to serve its matching `dist-directory-mcp-host/` shell. Cloudflare serves the web and MCP app assets from the corresponding `dist/` or `dist-directory/` release.

### Local Cloudflare Worker (production runtime)

```sh
npm run build
npm run dev:worker
# http://localhost:8787
```

### Standalone browser modes

```sh
npm run dev
```

Open any of these routes on `http://127.0.0.1:5277` (or `https://f1.mcp-events.workers.dev`):

- `/` — Pit wall with Watch, Drive, Historical races, and Strategy lab navigation
- `/?drive` — Solo manual cockpit race (runs locally in the browser; add `&circuit=las-vegas&laps=10`)
- `/?watch` — Watch a local 1× AI race across the 22-car grid
- `/?solo` — Solo pit-wall race (Ferrari #44 vs full grid)
- `/?strategy` — Strategy lab (undercuts, rain crossovers, fuel saving, double-stacks)
- `/?replay` — Historical Formula One races. Pick a race, or open `/?replay=9590&view=telemetry` for Monza in 2D.
- `/?track&circuit=silverstone` — Circuit flythrough with a Back to cameras link
- `/?spectate&camera=showroom` — Car showroom (`&angle=front|rear|side|wheel|steering|airbox|sidepod|halo`)

Choose **Graphics → Auto** or **High** on the Circuit step of Race setup. Auto adjusts resolution, shadows and detail as frame time changes. High adds a higher pixel budget, bloom and a projected wet-road reflection. The browser remembers the setting. Add `&quality=auto` or `&quality=high` to a drive, watch or tour URL to override it for that visit. Embedded races use a separate performance budget.

The Worker owner page at `/owner/live` accepts a pairing link from integrations that use `/api/live-pair`. Once the owner confirms the race, the page offers stop controls and a copyable spectator invitation. Ended races link to the archived feed.

### Historical Formula One replays

The race picker includes 193 archived Grand Prix races from 2018 through November 2026, grouped by season. The 2024 Italian and British Grands Prix are bundled. Other races load from [F1Archive](https://f1archive.org/docs) on demand. Coverage varies by race, especially for GPS in older sessions. Select a driver in the timing tower for speed, gear, throttle, brake, and lap time. On the 3D track, choose **Overview** for the field or **Follow** and **Chase** to track the selected car. Use **2D telemetry** to switch off the 3D track. Playback supports lap jumps, scrubbing, and speeds from 1× to 64×.

To watch a replay in chat, call `open_grand_prix_replay` with a race name, circuit and year, or ID. Use `list_grand_prix_replays` with `year` or `query` to find matching IDs. For a benchmark, set `mode` to `benchmark`, for example `{"race":"Silverstone 2024","mode":"benchmark","driver":44}` for Lewis Hamilton. If you omit `driver`, the session uses the winner. Subscribe to `grand_prix.strategy_required` with the returned `event_filter`, then choose **Start benchmark** in the app. The same flow uses ChatGPT Work on `/mcp` or the configured bearer token on the Worker's `/mcp/sep-events`.

Advance one checkpoint at a time. The event supplies timing and conditions at that point. The model can call `get_grand_prix_strategy_event` with the event ID for fuller telemetry. It calls `submit_grand_prix_radio` with the event ID and `action: "box"` plus a tyre compound, or `action: "extend"` to stay out. After the call or the two-minute response window, the viewer reveals what happened on that lap and records timing agreement, compound agreement, and response time. The cars follow the historical recording. Download the results to compare independent model runs.

Run `python3 scripts/update-replay-catalog.py` to refresh the F1Archive season index. The bundled recordings use [OpenF1 historical data](https://openf1.org/docs/). Import another completed race from 2023 onward by finding its `session_key` in OpenF1 and running:

```sh
python3 scripts/import-f1-replay.py SESSION_KEY --name 'Grand Prix name'
npm run build
```

The importer caches raw responses locally and updates the race picker. Imports can take several minutes because the API limits throughput. The 2D playback concept was inspired by [F1 Race Replay](https://github.com/IAmTomShaw/f1-race-replay).

---

## Verify & deploy

```sh
npm run build            # Typechecks (Node + Worker), Vite web/MCP/host builds, asset & template budgets
npm test                 # Vitest unit & physics suite
npm run test:mcp         # Playwright MCP Apps & host sandbox E2E tests
npm run test:worker      # Playwright Cloudflare workerd + Durable Object + webhook E2E tests
npm run test:e2e         # Playwright web and cockpit E2E tests
npm run test:visual      # Opt-in car and circuit reference captures
npm run test:pit-traffic          # Eight full-grid races, including a storm and safety car recall at each circuit
npm run test:circuits -- auto dry  # 1080p frame times across 12 camera and circuit combinations
npm run test:circuits -- high wet  # Repeat in heavy rain with projected reflections
npm run compare:circuits -- artifacts/before artifacts/after  # Compare matched runs for both presets
npm run worker:check     # Wrangler dry-run bundle check
```

Playwright runs headless by default. On macOS it uses full Chromium so the 3D renderer can use Metal. To show the browser windows for debugging, run `npm run test:e2e -- --headed`.

Production deploys to Cloudflare Workers (`f1` via [`wrangler.jsonc`](wrangler.jsonc)) using Durable Objects (`GameRoom`), static `ASSETS`, and per-IP / per-session rate limiting (`ROOM_CREATION`, `MCP_ROOM_CREATION`).

---

## Circuits, physics & assets

- **Physics (120 Hz fixed step):** Power/traction-limited acceleration, 8-speed gearbox, quadratic aero drag/downforce, slipstream & dirty air, tyre load sensitivity, combined braking/cornering friction envelope, thermal & wear tyre curves, hybrid ERS (`120 kW`, `4 MJ` deploy / `2 MJ` recovery per lap), fuel mass burn, pit lane physics, and collision/barrier impulse & damage.
- **Monza (`5,793.163 m`):** Real centreline from [`bacinger/f1-circuits`, `circuits/it-1922.geojson`](https://github.com/bacinger/f1-circuits/blob/master/circuits/it-1922.geojson) (MIT licence, [`data/LICENSE-f1-circuits.txt`](data/LICENSE-f1-circuits.txt)), with sectors and DRS zones referenced from the FIA circuit map.
- **Las Vegas (`6,227.823 m`):** 17-turn night street circuit with animated Sphere, floodlights, Strip hotels, Bellagio fountains, and underfloor sparks ([`data/LAS-VEGAS-REFERENCES.md`](data/LAS-VEGAS-REFERENCES.md)).
- **Silverstone (`5,884.036 m`)** follows the British Grand Prix layout through 18 turns. The Wing overlooks the Hamilton Straight pit lane, with a live Britannia screen, heritage airfield and Red Arrows flypast. Launch with `npm run demo:silverstone`. [Circuit sources](data/CIRCUITS-V2-SOURCES.md)
- **Spa-Francorchamps (`6,985.717 m`)** follows all 19 turns over 103 m of measured relief. The Ardennes weather screen shows the shower arriving at Eau Rouge before Blanchimont. Launch with `npm run demo:spa`. [Circuit sources](data/CIRCUITS-V2-SOURCES.md)
- [Bloodshot scenery](scripts/bloodshot/README.md) supplies the trackside buildings, race equipment, vehicles, flags, close-up grass and woodland on all four circuits. Per-circuit reflection maps capture the assembled venues. Regular builds use the included game assets.
- The existing GLB cars and base circuits retain their original geometry, baked ambient occlusion and animated spectators. Cars display real sponsor marks. See [asset attribution](src/race/assets/ATTRIBUTION.md) and [circuit sources](data/CIRCUITS-V2-SOURCES.md).
