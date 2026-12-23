# SNAKE 3D — First-Person Classic

A classic Snake game reimagined in first person, running on WebGL with Three.js.

## Run

ES modules need to be served over HTTP (opening `index.html` directly will not work).

From the project directory, run:

```powershell
python -m http.server 8123
```

Then open <http://127.0.0.1:8123/>.

## Install as an app (PWA)

When served over HTTPS (or localhost), the game registers `sw.js` and ships
`manifest.webmanifest` with 192/512 icons, so Chrome, Edge, and Android can
install it to the home screen and launch it standalone. The app shell, fonts,
Three.js, and icons are cached on the first visit, so the solo game keeps
working offline; multiplayer still needs the network.

- HUD, touch controls, and menus respect phone safe-area insets.
- On phones, light haptics fire on bites, deaths, new records, and achievement
  unlocks. Turn them off in Design Lab -> **Haptics**.

## Multiplayer

The game works solo with no server. To play with other snakes:

1. Start the relay in a second terminal:

   ```powershell
   cd server
   npm install
   npm start
   ```

   It listens on <http://localhost:3000>. Local clients connect to it
   automatically.

2. Open the game in two tabs. The HUD's **LINK** stat changes from `SOLO` to
   `ONLINE` / `2 LIVE`, and the other snake appears in its own colors in the
   3D view and on the minimap.

For GitHub Pages + Render, deploy the `server/` folder as a Render Web Service
(Root Directory `server`, build `npm install`, start `npm start`), then put the
Render URL in `config.js`:

```js
window.SNAKE_CONFIG = {
  serverUrl: "https://your-service.onrender.com",
};
```

If the client is loaded with no config, it stays in solo mode. A `?server=`
query parameter overrides the config for quick tests, and `?debug` still
exposes the debug object.

Full deployment, CORS lock-down, and protocol details are in
[`server/README.md`](server/README.md).

### Private invite rooms

By default everyone joins the public lobby (`MAIN`). To play only with
friends, use the room bar under the title-screen actions:

- **CREATE + INVITE** (public lobby) opens a fresh private room, switches you
  into it, and copies its invite link (`?room=CODE`) to the clipboard.
- **INVITE LINK** (inside a private room) copies that room's link again.
- Anyone opening the link joins that room and sees only its players, shared
  fruit, map/fruit settings, and ladder. The room code is shown on the bar and
  kept in the address bar.
- **LEAVE ROOM** returns you to the public lobby and removes `room` from the
  address.

Invite links keep other query parameters (such as `?server=` for testing).
Old relays that do not know about rooms simply hide the room bar and keep the
public lobby working.

### How it works

- Each browser simulates its own snake locally, so steering has zero added
  latency.
- It publishes its snake 20 times per second. The relay validates/clamps the
  payload and broadcasts everyone's latest state.
- Remote snakes are smoothly interpolated between 20 Hz snapshots, colored
  from each player's Design Lab choice, and mirrored on the minimap.
- Every player can set an **online name** in the Design Lab (up to 12
  characters). The relay carries it with each snapshot. A live **SNAKES**
  ladder under the minimap ranks the top five by length (then score), marks
  your row with `· YOU`, and toasts when players join, leave, or take the lead.
- Fruit is **shared**: the relay owns fruit positions, kinds, and count, so
  every snake in the lobby races for the same fruit. Eating a fruit removes it
  for everyone and the relay drops a fresh one.
- The **map size** and **fruit count** are lobby-wide settings. Change them
  from the Design Lab and every connected client in your room follows; the map
  can only be resized while nobody is mid-run.
- Each invite room has its own players, shared fruit, lobby settings, and
  ladder; the public `MAIN` room is always available and invite rooms are
  cleaned up a few minutes after they empty.
- If the relay is asleep or unreachable, the game keeps running solo with a
  private board and fruit, and the client retries in the background.

## Controls

| Key | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Steer left / right |
| `Space` | Sprint (hold) |
| `C` | Toggle first-person / follow camera |
| `P` / `Esc` | Pause / resume |
| `R` | Restart |
| `M` | Mute audio |
| `Enter` | Start / resume |

On touch devices: swipe left/right to steer, or use the on-screen buttons.

## Daily Challenge

Pick the **DAILY** card on the title screen for a seeded run everyone shares:
every player gets the same 25 x 25 board, 3 mixed fruit, and the same fruit
layout for that calendar day.

- **One attempt per day.** Starting the run uses your attempt immediately;
  leaving early still counts. The result card and the run-over screen show
  your daily score, and play again is locked until tomorrow.
- **Streaks.** Finish on consecutive days to build a streak. The card shows
  the live streak once you have finished today or yesterday; missing a day
  resets it on your next finish. Your best daily streak and best daily score
  are kept too.
- Daily runs are **solo only**: the relay's lobby ladder, shared fruit, and
  settings broadcasts are ignored for the whole attempt, and the fixed rules
  are locked in the Design Lab until you return to the main menu.
- Your normal saved Design Lab layout comes back when you leave the daily run.
  Daily progress lives in `localStorage` under `classic-snake-3d-daily`, keyed
  by your local date.

## Design Lab

Choose **DESIGN** on the title screen to customize the game. Changes apply instantly and are saved on the device.

- **Online name** - shown to other snakes in the ladder and join/leave toasts (blank becomes `SNAKE`).
- **Haptics** - vibration feedback on phones (on by default; saved per device).
- **Lifetime stats** - best score, best length, best chain, runs finished, total fruit eaten, and record streak (consecutive runs that set a new personal best).
- **Achievements** - eight unlockable badges: First Bite (eat 1 fruit), Fruit Feast (20 fruit in one run), Chain Master (x5 chain), Half Century (length 50), Big Board (length 10 on 45 x 45), High Roller (500 in one run), Orchard (100 fruit total), and Regular (finish 10 runs).
- **Snake color** - Classic, Emerald, Royal, Grape, Lava, Candy, or Gold.
- **Fruit skin** — Mixed, or a single skin: Apple, Orange, Banana, Berry, Melon, Cherry.
- **Fruit on board** — 1, 3, or 5 simultaneous fruits to chase (lobby-wide online).
- **Map size** — 25 × 25, 35 × 35, or 45 × 45 (lobby-wide online).
- **Background** — Garden, Sunset, Night, Snow, or Candy themes with matching sky, lighting, and board.
- **Floor** — the classic checkerboard, or your own image from a file or URL. The image is drawn once inside every tile and saved on this device. URL images need a host that allows cross-origin access; if one is blocked, download it and upload the file instead.

## Rules

- Eat fruit to grow. Fruit chain into a combo when eaten quickly (up to x9).
- Every snake starts at 3 blocks and shares the same fruit with everyone else in the lobby.
- Each fruit scores independently, so more fruit means more chances to chain.
- Sprint drains the sprint meter; it recharges when released.
- Hitting the garden fence or your own body ends the run.
- The **Daily Challenge** uses a fixed 25 x 25 board and 3 mixed fruit, seeded
  by the date, with one attempt per day.
- Best score, lifetime stats, achievements, daily progress, and design choices are saved in `localStorage`. Run stats are finalized when the run ends; achievement unlocks are announced with a toast.

## Files

- `index.html` — HUD, menus, overlays, import map
- `styles.css` — pixel/retro UI styling and responsive layout
- `main.js` — Three.js scene, gameplay, camera, audio, minimap, remote snakes
- `multiplayer.js` — Socket.io connection, snapshot publish/apply, smoothing
- `config.js` - Render server URL (empty = solo play)
- `manifest.webmanifest`, `sw.js`, `icons/` - installable app metadata, offline cache, and icons
- `server/` - Express + Socket.io relay, Render deployment notes
- `vendor/` — locally vendored Three.js, addons, fonts and Socket.io client
