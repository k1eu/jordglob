# JordGlob

A small, fully modifiable **spherical voxel planet** rendered with **pure WebGPU** (raw API + WGSL). No Three.js, Babylon, PlayCanvas, TWGL, or other engines.

Inspired by Notch’s *JordGlob* prototype: first-person sandbox on a round world, forests you can walk through, dig and build, then fly until you see the whole planet from space.

## How to run

Needs **Bun** and **Chrome 113+** (or another browser with WebGPU).

```bash
bun install
bun run dev
```

Open `http://localhost:5173`. Click **CLICK TO PLAY** (anywhere on the overlay). Pointer lock captures the mouse; if the browser denies it (some macOS Chrome setups), look with click-drag instead. Esc pauses and brings the overlay back.

Bun is the package manager and runtime; Vite is the bundler/dev server (`bun --bun vite`). WGSL lives in `src/shaders/*.wgsl` and is imported with Vite `?raw`. Shader edits hot-reload pipelines without regenerating the planet.

Useful query flags:

- `?demo=1` — cinematic walk / dig / fly-to-space (no pointer lock)
- `?seed=1337` — planet seed (default `1337`)
- `?shot=forest|coast|space` — freeze a still for screenshots

```bash
bun run typecheck
bun run test:walk          # headless spawn + WASD physics
bun run test:walk-browser  # Playwright: click overlay, hold W (needs bun run dev)
bun run build
bun run preview
```

If WebGPU is missing, the page shows a clear error instead of a blank canvas.

### Linux / software WebGPU

On machines without a real GPU (CI, cloud VMs), Chrome’s SwiftShader adapter works:

```bash
google-chrome --no-sandbox --enable-unsafe-webgpu \
  --enable-webgpu-developer-features --use-webgpu-adapter=swiftshader \
  --ignore-gpu-blocklist http://localhost:5173
```

`--enable-features=Vulkan` plus `--use-vulkan=swiftshader` can lose the device; prefer `--use-webgpu-adapter=swiftshader`.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move (tangent to the planet) |
| Mouse | Look (pointer lock, or click-drag if lock is denied) |
| Space | Jump / fly up |
| Shift | Sprint / fly faster |
| Ctrl or C | Fly down |
| F | Toggle flight |
| LMB | Dig |
| RMB | Place selected block |
| 1–8 / wheel | Hotbar |
| R | Respawn |
| L | Save edits to `localStorage` |
| Esc | Pause (show overlay) / release mouse |

Gravity always points at the planet center. Flight lets you leave the atmosphere, orbit, and come back down.

## Architecture

The planet is a **128³ cartesian voxel grid** whose occupied cells form a spherical shell (hollow core + terrain + radial trees + a few clouds). That is the “similar mapping” to a cube-sphere: gravity and the horizon are spherical, every block is editable, and from space the silhouette is a globe.

```
vite.config.ts   Vite dev/preview (run under Bun)
src/
  main.ts        bootstrap + shader HMR
  game.ts        loop, input, demo, save/load, dirty remesh
  world.ts       dense voxel store, DDA raycast, seed + edit list
  generate.ts    seeded continents, biomes, trees, clouds, spawn
  mesh.ts        greedy meshing + per-vertex ambient occlusion
  player.ts      planet-up FPS, collision capsules, fly
  renderer.ts    WebGPU device, swapchain, pipelines
  shaders.ts     concatenates WGSL imported with ?raw
  shaders/       common / sky / terrain / water .wgsl
  water.ts       cube-sphere ocean mesh (waves in the vertex shader)
  noise.ts       Perlin FBM / ridged
  math.ts        vec3 / mat4 helpers
```

**Generation** is a seeded height field on the sphere (domain-warped FBM + ridged mountains), then biome paint: ocean floor, beaches, grassland, forest, rock, polar snow. Trees grow along the dominant radial axis. Edits overlay the generated volume and persist as `{ seed, edits[] }` in `localStorage`.

**Meshing** is greedy (0fps-style) per 16³ chunk with Minecraft-style corner AO. Dig/place remeshes the touched chunk and its neighbors.

**Rendering** is raw WebGPU, drawn straight to the swapchain (ACES tonemap in the fragment shaders so SwiftShader/software adapters stay stable):

1. Fullscreen sky + Rayleigh/Mie atmosphere and a starfield that fades in with altitude
2. Opaque terrain (sun + hemisphere + vertex AO + aerial fog)
3. Transparent cube-sphere water with fresnel and sun spec

No engine, no scene graph. Uniforms are one 256-byte buffer shared by every pass.

## What’s intentionally small

This is a first slice, not a game. No inventory crafting, no caves, no multiplayer, no streaming of infinite worlds. The globe is 128 blocks across so the whole thing stays in memory and still reads as a planet from orbit.

## Captured playtest

Screenshots and a ~48s cinematic (`?demo=1`) live in `artifacts/`:

- `01_forest.png` — canopy, grass, and a curved ocean horizon
- `02_build.png` — stone placed in the forest
- `03_coast.png` — sand, trees, and water
- `04_from_space.png` — full globe from orbit
- `gameplay.mp4` — walk / dig / place / fly to space
- `05_bun_verify.png` — orbit still after the Bun-only serve path
- `06_vite_bun.png` — orbit still after bringing Vite back under Bun
- `07_overlay.png` / `08_after_click.png` / `09_walking.png` / `10_walk_horizon.png` — click-to-play then real WASD walk
- `walking.mp4` — Playwright recording: overlay click, then holding W on the surface

On SwiftShader the HUD will read ~13–15 fps; a normal laptop GPU is the 60 fps target.
