# JordGlob

A small, fully modifiable **spherical voxel planet** rendered with **pure WebGPU** (raw API + WGSL). No Three.js, Babylon, PlayCanvas, TWGL, or other engines.

Inspired by Notch’s *JordGlob* prototype: first-person sandbox on a round world, forests you can walk through, dig and build, then fly until you see the whole planet from space.

## How to run

Needs **Chrome 113+** (or another browser with WebGPU).

```bash
npm install
npm run dev
```

Open the URL Vite prints (typically `http://localhost:5173`). Click the canvas to capture the mouse.

Useful query flags:

- `?demo=1` — cinematic walk / dig / fly-to-space (no pointer lock)
- `?seed=1337` — planet seed (default `1337`)

Production build:

```bash
npm run build
npm run preview
```

If WebGPU is missing, the page shows a clear error instead of a blank canvas.

### Linux / software WebGPU

```bash
google-chrome --enable-unsafe-webgpu --enable-features=Vulkan \
  --ignore-gpu-blocklist http://localhost:5173
```

## Controls

| Input | Action |
| --- | --- |
| WASD | Move (tangent to the planet) |
| Mouse | Look (pointer lock) |
| Space | Jump / fly up |
| Shift | Sprint / fly faster |
| Ctrl or C | Fly down |
| F | Toggle flight |
| LMB | Dig |
| RMB | Place selected block |
| 1–8 / wheel | Hotbar |
| R | Respawn |
| L | Save edits to `localStorage` |
| Esc | Release mouse |

Gravity always points at the planet center. Flight lets you leave the atmosphere, orbit, and come back down.

## Architecture

The planet is a **128³ cartesian voxel grid** whose occupied cells form a spherical shell (hollow core + terrain + radial trees + a few clouds). That is the “similar mapping” to a cube-sphere: gravity and the horizon are spherical, every block is editable, and from space the silhouette is a globe.

```
src/
  main.ts        bootstrap
  game.ts        loop, input, demo, save/load, dirty remesh
  world.ts       dense voxel store, DDA raycast, seed + edit list
  generate.ts    seeded continents, biomes, trees, clouds, spawn
  mesh.ts        greedy meshing + per-vertex ambient occlusion
  player.ts      planet-up FPS, collision capsules, fly
  renderer.ts    WebGPU device, HDR MSAA, pipelines
  shaders.ts     WGSL: sky/atmosphere, terrain, water, ACES tonemap
  water.ts       cube-sphere ocean mesh (waves in the vertex shader)
  noise.ts       Perlin FBM / ridged
  math.ts        vec3 / mat4 helpers
```

**Generation** is a seeded height field on the sphere (domain-warped FBM + ridged mountains), then biome paint: ocean floor, beaches, grassland, forest, rock, polar snow. Trees grow along the dominant radial axis. Edits overlay the generated volume and persist as `{ seed, edits[] }` in `localStorage`.

**Meshing** is greedy (0fps-style) per 16³ chunk with Minecraft-style corner AO. Dig/place remeshes the touched chunk and its neighbors.

**Rendering** is raw WebGPU:

1. 4× MSAA HDR (`rgba16float`)
2. Fullscreen sky + analytical-ish Rayleigh/Mie atmosphere
3. Opaque terrain (sun + hemisphere + vertex AO + aerial fog)
4. Transparent cube-sphere water with fresnel and sun spec
5. ACES tonemap + gamma to the swapchain

No engine, no scene graph. Uniforms are one 256-byte buffer shared by every pass.

## What’s intentionally small

This is a first slice, not a game. No inventory crafting, no caves, no multiplayer, no streaming of infinite worlds. The globe is 128 blocks across so the whole thing stays in memory and still reads as a planet from orbit.
