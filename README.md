# SNAKE 3D — First-Person Classic

A classic Snake game reimagined in first person, running on WebGL with Three.js.

## Run

ES modules need to be served over HTTP (opening `index.html` directly will not work).

From the project directory, run:

```powershell
python -m http.server 8123
```

Then open <http://127.0.0.1:8123/>.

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

## Design Lab

Choose **DESIGN** on the title screen to customize the game. Changes apply instantly and are saved on the device.

- **Snake color** — Classic, Emerald, Royal, Grape, Lava, Candy, or Gold.
- **Fruit skin** — Mixed, or a single skin: Apple, Orange, Banana, Berry, Melon, Cherry.
- **Fruit on board** — 1, 3, or 5 simultaneous fruits to chase.
- **Background** — Garden, Sunset, Night, Snow, or Candy themes with matching sky, lighting, and board.

## Rules

- Eat fruit to grow. Fruit chain into a combo when eaten quickly (up to x9).
- Each fruit on the board scores independently, so more fruit means more chances to chain.
- Sprint drains the sprint meter; it recharges when released.
- Hitting the garden fence or your own body ends the run.
- Best score and design choices are saved in `localStorage`.

## Files

- `index.html` — HUD, menus, overlays, import map
- `styles.css` — pixel/retro UI styling and responsive layout
- `main.js` — Three.js scene, gameplay, camera, audio, minimap
- `vendor/` — locally vendored Three.js, addons and fonts (fully offline)
