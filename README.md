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

## Rules

- Eat apples to grow. Apples chain into a combo when eaten quickly (up to x9).
- Sprint drains the sprint meter; it recharges when released.
- Hitting the garden fence or your own body ends the run.
- Best score is saved in `localStorage`.

## Files

- `index.html` — HUD, menus, overlays, import map
- `styles.css` — pixel/retro UI styling and responsive layout
- `main.js` — Three.js scene, gameplay, camera, audio, minimap
- `vendor/` — locally vendored Three.js, addons and fonts (fully offline)
