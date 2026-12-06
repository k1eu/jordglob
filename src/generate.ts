import { fbm3, ridged3 } from "./noise";
import { hash3, mulberry32, normalize, vec3, type Vec3 } from "./math";
import { Block } from "./voxels";
import {
  CENTER,
  INNER_RADIUS,
  OUTER_RADIUS,
  SEA_LEVEL,
  SIZE,
  World,
} from "./world";

function dirOf(x: number, y: number, z: number, out: Vec3): Vec3 {
  return normalize(vec3(x - CENTER, y - CENTER, z - CENTER), out);
}

function heightField(dir: Vec3, seed: number): number {
  const warp = fbm3(dir[0] * 3.1, dir[1] * 3.1, dir[2] * 3.1, seed + 7, 4);
  const wx = dir[0] * 2.05 + warp * 0.55;
  const wy = dir[1] * 2.05 + fbm3(dir[0] + 20, dir[1], dir[2], seed + 11, 3) * 0.55;
  const wz = dir[2] * 2.05 + fbm3(dir[0], dir[1] + 20, dir[2], seed + 19, 3) * 0.55;
  const continent = fbm3(wx, wy, wz, seed, 5);
  const detail = fbm3(dir[0] * 8.5, dir[1] * 8.5, dir[2] * 8.5, seed + 3, 4) * 0.18;
  const ridge = ridged3(wx * 1.6, wy * 1.6, wz * 1.6, seed + 29, 4);
  const mountainMask = Math.max(0, continent - 0.12);
  return continent * 0.85 + detail + ridge * ridge * mountainMask * 0.9;
}

function moistureOf(dir: Vec3, seed: number): number {
  return fbm3(dir[0] * 3.4 + 40, dir[1] * 3.4, dir[2] * 3.4 - 12, seed + 41, 4);
}

export type GenProgress = (done: number, total: number, label: string) => void;

export function generateWorld(seed: number, onProgress?: GenProgress): World {
  const voxels = new Uint8Array(SIZE * SIZE * SIZE);
  const dir: Vec3 = vec3();
  const total = SIZE * SIZE;
  let done = 0;

  const inner2 = INNER_RADIUS * INNER_RADIUS;
  const outer2 = OUTER_RADIUS * OUTER_RADIUS;

  for (let z = 0; z < SIZE; z++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const dx = x - CENTER;
        const dy = y - CENTER;
        const dz = z - CENTER;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 > outer2 || r2 < inner2 - 8) continue;
        const r = Math.sqrt(r2);
        dirOf(x, y, z, dir);
        const h = heightField(dir, seed);
        const surface = SEA_LEVEL + 0.6 + h * 9.2;
        if (r > surface) continue;

        const moist = moistureOf(dir, seed);
        const polar = Math.abs(dir[1]);
        const depth = surface - r;
        const i = x + SIZE * (y + SIZE * z);

        if (r < INNER_RADIUS + 0.8) {
          voxels[i] = Block.Bedrock;
          continue;
        }

        let id: number;
        if (depth > 5.5) {
          id = Block.Stone;
        } else if (surface < SEA_LEVEL + 0.55) {
          id = depth < 1.2 ? Block.Sand : depth < 3.2 ? Block.Sand : Block.Gravel;
          if (depth > 2.4 && hash3(x, y, z) < 0.18) id = Block.Clay;
        } else if (polar > 0.78 && surface > SEA_LEVEL + 1.2) {
          id = depth < 1.4 ? Block.Snow : Block.Stone;
        } else if (h > 0.42 && depth < 2.2) {
          id = polar > 0.62 ? Block.Snow : Block.Stone;
          if (depth > 0.6 && hash3(x + 3, y, z) < 0.35) id = Block.Gravel;
        } else if (depth < 1.05) {
          id = surface < SEA_LEVEL + 1.65 ? Block.Sand : Block.Grass;
        } else if (depth < 3.4) {
          id = Block.Dirt;
        } else {
          id = Block.Stone;
        }

        if (moist < -0.18 && id === Block.Grass && surface < SEA_LEVEL + 4) {
          id = Block.Sand;
        }
        voxels[i] = id;
      }
    }
    done += SIZE;
    if (z % 8 === 0) onProgress?.(done, total, "Sculpting continents");
  }

  plantTrees(voxels, seed, onProgress);
  plantClouds(voxels, seed);

  const world = new World(seed, voxels);
  pickSpawn(world, seed);
  return world;
}

function plantTrees(voxels: Uint8Array, seed: number, onProgress?: GenProgress): void {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const dir: Vec3 = vec3();
  let planted = 0;
  const attempts = 2800;
  for (let n = 0; n < attempts; n++) {
    const x = 2 + Math.floor(rng() * (SIZE - 4));
    const y = 2 + Math.floor(rng() * (SIZE - 4));
    const z = 2 + Math.floor(rng() * (SIZE - 4));
    const dx = x - CENTER;
    const dy = y - CENTER;
    const dz = z - CENTER;
    const r = Math.hypot(dx, dy, dz);
    if (r < SEA_LEVEL + 2 || r > OUTER_RADIUS - 2) continue;
    dirOf(x, y, z, dir);
    const h = heightField(dir, seed);
    const surface = SEA_LEVEL + 0.6 + h * 9.2;
    if (Math.abs(r - surface) > 1.35) continue;
    if (h > 0.38) continue;
    if (Math.abs(dir[1]) > 0.74) continue;
    const moist = moistureOf(dir, seed);
    if (moist < 0.02) continue;
    const i = x + SIZE * (y + SIZE * z);
    if (voxels[i] !== Block.Grass) continue;
    if (rng() > 0.62) continue;

    const trunk = 4 + Math.floor(rng() * 4);
    const leafR = 2 + (rng() > 0.7 ? 1 : 0);
    placeTree(voxels, x, y, z, dir, trunk, leafR);
    planted++;
    if (planted > 520) break;
  }
  onProgress?.(1, 1, `Grew ${planted} trees`);
}

function dominantStep(dir: Vec3): Vec3 {
  const ax = Math.abs(dir[0]);
  const ay = Math.abs(dir[1]);
  const az = Math.abs(dir[2]);
  if (ax >= ay && ax >= az) return vec3(Math.sign(dir[0]) || 1, 0, 0);
  if (ay >= ax && ay >= az) return vec3(0, Math.sign(dir[1]) || 1, 0);
  return vec3(0, 0, Math.sign(dir[2]) || 1);
}

function placeTree(
  voxels: Uint8Array,
  x: number,
  y: number,
  z: number,
  dir: Vec3,
  trunk: number,
  leafR: number,
): void {
  const step = dominantStep(dir);
  let tx = x;
  let ty = y;
  let tz = z;
  for (let i = 0; i < trunk; i++) {
    tx += step[0];
    ty += step[1];
    tz += step[2];
    setIf(voxels, tx, ty, tz, Block.Wood);
  }
  const cx = tx;
  const cy = ty;
  const cz = tz;
  for (let oz = -leafR; oz <= leafR; oz++) {
    for (let oy = -leafR; oy <= leafR; oy++) {
      for (let ox = -leafR; ox <= leafR; ox++) {
        const d = ox * ox + oy * oy + oz * oz;
        if (d > leafR * leafR + 1) continue;
        if (d <= 0.2) continue;
        if (hash3(cx + ox, cy + oy, cz + oz) < 0.12 && d > leafR) continue;
        const id = voxels[(cx + ox) + SIZE * ((cy + oy) + SIZE * (cz + oz))];
        if (id === Block.Wood) continue;
        setIf(voxels, cx + ox, cy + oy, cz + oz, Block.Leaves);
      }
    }
  }
  setIf(voxels, cx, cy, cz, Block.Wood);
  setIf(voxels, cx + step[0], cy + step[1], cz + step[2], Block.Leaves);
}

function setIf(voxels: Uint8Array, x: number, y: number, z: number, t: number): void {
  if (x < 0 || y < 0 || z < 0 || x >= SIZE || y >= SIZE || z >= SIZE) return;
  const i = x + SIZE * (y + SIZE * z);
  const cur = voxels[i]!;
  if (cur === Block.Bedrock) return;
  voxels[i] = t;
}

function plantClouds(voxels: Uint8Array, seed: number): void {
  const rng = mulberry32(seed ^ 0x85ebca6b);
  const puffs = 26;
  for (let p = 0; p < puffs; p++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const dir = vec3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
    const h = heightField(dir, seed);
    const surface = SEA_LEVEL + 0.6 + h * 9.2;
    const cr = surface + 11 + rng() * 6;
    const cx = CENTER + dir[0] * cr;
    const cy = CENTER + dir[1] * cr;
    const cz = CENTER + dir[2] * cr;
    const rx = 3 + Math.floor(rng() * 5);
    const ry = 1 + Math.floor(rng() * 2);
    const rz = 3 + Math.floor(rng() * 5);
    for (let oz = -rz; oz <= rz; oz++) {
      for (let oy = -ry; oy <= ry; oy++) {
        for (let ox = -rx; ox <= rx; ox++) {
          const e = (ox * ox) / (rx * rx) + (oy * oy) / (ry * ry + 0.4) + (oz * oz) / (rz * rz);
          if (e > 1.05) continue;
          if (rng() < 0.12) continue;
          setIf(voxels, Math.round(cx + ox), Math.round(cy + oy), Math.round(cz + oz), Block.Cloud);
        }
      }
    }
  }
}

function pickSpawn(world: World, seed: number): void {
  const rng = mulberry32(seed ^ 0xc2b2ae35);
  let best = -1;
  let bestPos = vec3(CENTER, SEA_LEVEL + 10, CENTER);
  let bestLook = vec3(1, 0, 0);
  const dir: Vec3 = vec3();

  for (let n = 0; n < 1800; n++) {
    const x = 4 + Math.floor(rng() * (SIZE - 8));
    const y = 4 + Math.floor(rng() * (SIZE - 8));
    const z = 4 + Math.floor(rng() * (SIZE - 8));
    if (world.get(x, y, z) !== Block.Grass) continue;
    dirOf(x, y, z, dir);
    const step = dominantStep(dir);
    const above = world.get(x + step[0], y + step[1], z + step[2]);
    const above2 = world.get(x + step[0] * 2, y + step[1] * 2, z + step[2] * 2);
    if (above !== Block.Air || above2 !== Block.Air) continue;
    const r = Math.hypot(x - CENTER, y - CENTER, z - CENTER);
    if (r < SEA_LEVEL + 2.4) continue;

    let leaves = 0;
    for (let oz = -8; oz <= 8; oz++) {
      for (let oy = -8; oy <= 8; oy++) {
        for (let ox = -8; ox <= 8; ox++) {
          const id = world.get(x + ox, y + oy, z + oz);
          if (id === Block.Leaves) leaves++;
        }
      }
    }
    // Prefer forest clearings with trees in view, not underwater.
    const score = leaves * 2 + (r - SEA_LEVEL) * 4;
    if (leaves < 12) continue;
    if (score > best) {
      best = score;
      const feet = vec3(x + 0.5 + step[0] * 0.05, y + 0.5 + step[1] * 0.05, z + 0.5 + step[2] * 0.05);
      maddInPlace(feet, dir, 2.05);
      bestPos = feet;
      // Look toward a nearby tree-ish tangent.
      const look = tangentTowardTrees(world, feet, dir);
      bestLook = look;
    }
  }
  world.spawn = bestPos;
  world.spawnLook = bestLook;
}

function maddInPlace(a: Vec3, b: Vec3, s: number): void {
  a[0] += b[0] * s;
  a[1] += b[1] * s;
  a[2] += b[2] * s;
}

function tangentTowardTrees(world: World, pos: Vec3, up: Vec3): Vec3 {
  let acc = vec3();
  for (let z = -10; z <= 10; z++) {
    for (let y = -10; y <= 10; y++) {
      for (let x = -10; x <= 10; x++) {
        if (world.get(Math.floor(pos[0]) + x, Math.floor(pos[1]) + y, Math.floor(pos[2]) + z) !== Block.Leaves) {
          continue;
        }
        acc[0] += x;
        acc[1] += y;
        acc[2] += z;
      }
    }
  }
  const d = acc[0] * up[0] + acc[1] * up[1] + acc[2] * up[2];
  acc[0] -= up[0] * d;
  acc[1] -= up[1] * d;
  acc[2] -= up[2] * d;
  const l = Math.hypot(acc[0], acc[1], acc[2]);
  if (l < 0.001) {
    const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    return normalize(vec3(
      up[1] * ref[2] - up[2] * ref[1],
      up[2] * ref[0] - up[0] * ref[2],
      up[0] * ref[1] - up[1] * ref[0],
    ));
  }
  return normalize(acc);
}
