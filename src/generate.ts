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
  const detail = fbm3(dir[0] * 8.5, dir[1] * 8.5, dir[2] * 8.5, seed + 3, 4) * 0.16;
  const ridge = ridged3(wx * 1.6, wy * 1.6, wz * 1.6, seed + 29, 4);
  const mountainMask = Math.max(0, continent - 0.04);
  // Bias upward so continents cover ~half the globe; oceans still read from orbit.
  return continent * 0.70 + 0.28 + detail + ridge * ridge * mountainMask * 0.82;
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
        const surface = SEA_LEVEL - 1.6 + h * 11.5;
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
        } else if (polar > 0.88 && surface > SEA_LEVEL + 1.2) {
          id = depth < 1.4 ? Block.Snow : Block.Stone;
        } else if (h > 0.42 && depth < 2.2) {
          id = polar > 0.62 ? Block.Snow : Block.Stone;
          if (depth > 0.6 && hash3(x + 3, y, z) < 0.35) id = Block.Gravel;
        } else if (depth < 1.05) {
          id = surface < SEA_LEVEL + 1.15 ? Block.Sand : Block.Grass;
        } else if (depth < 3.4) {
          id = Block.Dirt;
        } else {
          id = Block.Stone;
        }

        if (moist < -0.38 && id === Block.Grass && surface < SEA_LEVEL + 3.2) {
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

function randomDir(rng: () => number, out: Vec3): Vec3 {
  const u = rng() * 2 - 1;
  const t = rng() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  out[0] = s * Math.cos(t);
  out[1] = u;
  out[2] = s * Math.sin(t);
  return out;
}

function plantTrees(voxels: Uint8Array, seed: number, onProgress?: GenProgress): void {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const dir: Vec3 = vec3();
  let planted = 0;
  for (let n = 0; n < 9000; n++) {
    randomDir(rng, dir);
    const h = heightField(dir, seed);
    const surface = SEA_LEVEL - 1.6 + h * 11.5;
    if (surface < SEA_LEVEL + 1.5) continue;
    if (h > 0.40) continue;
    if (Math.abs(dir[1]) > 0.78) continue;
    if (moistureOf(dir, seed) < -0.12) continue;
    const x = Math.round(CENTER + dir[0] * surface);
    const y = Math.round(CENTER + dir[1] * surface);
    const z = Math.round(CENTER + dir[2] * surface);
    const i = x + SIZE * (y + SIZE * z);
    if (i < 0 || i >= voxels.length) continue;
    if (voxels[i] !== Block.Grass) continue;
    if (rng() > 0.58) continue;
    const trunk = 4 + Math.floor(rng() * 4);
    const leafR = 2 + (rng() > 0.55 ? 1 : 0);
    placeTree(voxels, x, y, z, dir, trunk, leafR);
    planted++;
    if (planted > 1100) break;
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
    const surface = SEA_LEVEL - 1.6 + h * 11.5;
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

  for (let n = 0; n < 8000; n++) {
    randomDir(rng, dir);
    const h = heightField(dir, seed);
    const surface = SEA_LEVEL - 1.6 + h * 11.5;
    if (surface < SEA_LEVEL + 2.6) continue;
    const x = Math.round(CENTER + dir[0] * surface);
    const y = Math.round(CENTER + dir[1] * surface);
    const z = Math.round(CENTER + dir[2] * surface);
    if (world.get(x, y, z) !== Block.Grass) continue;

    const feet = standPoint(world, x, y, z, dir);
    if (!feet) continue;
    if (!capsuleClear(world, feet, dir)) continue;

    let near = 0;
    let mid = 0;
    for (let oz = -16; oz <= 16; oz++) {
      for (let oy = -8; oy <= 8; oy++) {
        for (let ox = -16; ox <= 16; ox++) {
          if (world.get(x + ox, y + oy, z + oz) !== Block.Leaves) continue;
          const d = Math.hypot(ox, oy, oz);
          if (d <= 4.2) near++;
          else if (d <= 16) mid++;
        }
      }
    }
    if (near > 0) continue;

    const eye = vec3(feet[0] + dir[0] * 1.52, feet[1] + dir[1] * 1.52, feet[2] + dir[2] * 1.52);
    const look = bestClearLook(world, eye, dir);
    if (!lookClear(world, eye, look, 7)) continue;

    const score = mid * 2 + (surface - SEA_LEVEL);
    if (mid < 6) continue;
    if (score > best) {
      best = score;
      bestPos = feet;
      bestLook = look;
    }
  }
  if (best < 0) {
    for (let n = 0; n < 6000; n++) {
      randomDir(rng, dir);
      const h = heightField(dir, seed);
      const surface = SEA_LEVEL - 1.6 + h * 11.5;
      if (surface < SEA_LEVEL + 1.8) continue;
      const x = Math.round(CENTER + dir[0] * surface);
      const y = Math.round(CENTER + dir[1] * surface);
      const z = Math.round(CENTER + dir[2] * surface);
      if (world.get(x, y, z) !== Block.Grass && world.get(x, y, z) !== Block.Sand) continue;
      const feet = standPoint(world, x, y, z, dir);
      if (!feet || !capsuleClear(world, feet, dir)) continue;
      const eye = vec3(feet[0] + dir[0] * 1.52, feet[1] + dir[1] * 1.52, feet[2] + dir[2] * 1.52);
      bestPos = feet;
      bestLook = bestClearLook(world, eye, dir);
      best = 1;
      break;
    }
  }
  world.spawn = bestPos;
  world.spawnLook = bestLook;
  pickCoast(world, seed);
}

function standPoint(world: World, x: number, y: number, z: number, dir: Vec3): Vec3 | null {
  const p = vec3(x + 0.5, y + 0.5, z + 0.5);
  for (let i = 1; i <= 20; i++) {
    const t = i * 0.2;
    const qx = p[0] + dir[0] * t;
    const qy = p[1] + dir[1] * t;
    const qz = p[2] + dir[2] * t;
    if (world.solid(Math.floor(qx), Math.floor(qy), Math.floor(qz))) continue;
    return vec3(qx + dir[0] * 0.4, qy + dir[1] * 0.4, qz + dir[2] * 0.4);
  }
  return null;
}

function capsuleClear(world: World, feet: Vec3, up: Vec3): boolean {
  for (let i = 0; i < 5; i++) {
    const t = 0.25 + i * 0.35;
    const cx = feet[0] + up[0] * t;
    const cy = feet[1] + up[1] * t;
    const cz = feet[2] + up[2] * t;
    for (const o of [-0.28, 0, 0.28]) {
      if (world.solid(Math.floor(cx + o), Math.floor(cy), Math.floor(cz))) return false;
      if (world.solid(Math.floor(cx), Math.floor(cy + o), Math.floor(cz))) return false;
      if (world.solid(Math.floor(cx), Math.floor(cy), Math.floor(cz + o))) return false;
    }
  }
  return true;
}

function pickCoast(world: World, seed: number): void {
  const rng = mulberry32(seed ^ 0x27d4eb2f);
  const dir: Vec3 = vec3();
  let best = -1;
  for (let n = 0; n < 3500; n++) {
    randomDir(rng, dir);
    const h = heightField(dir, seed);
    const surface = SEA_LEVEL - 1.6 + h * 11.5;
    if (surface < SEA_LEVEL + 0.4 || surface > SEA_LEVEL + 2.4) continue;
    const x = Math.round(CENTER + dir[0] * surface);
    const y = Math.round(CENTER + dir[1] * surface);
    const z = Math.round(CENTER + dir[2] * surface);
    const id = world.get(x, y, z);
    if (id !== Block.Sand && id !== Block.Grass) continue;
    const step = dominantStep(dir);
    if (world.get(x + step[0], y + step[1], z + step[2]) !== Block.Air) continue;
    const score = (SEA_LEVEL + 1.6 - Math.abs(surface - SEA_LEVEL - 1.1)) * 10;
    if (score > best) {
      best = score;
      const feet = vec3(x + 0.5, y + 0.5, z + 0.5);
      maddInPlace(feet, dir, 2.4);
      world.coast = feet;
      const eye = vec3(feet[0] + dir[0] * 1.5, feet[1] + dir[1] * 1.5, feet[2] + dir[2] * 1.5);
      world.coastLook = bestOceanLook(world, eye, dir);
    }
  }
}

function maddInPlace(a: Vec3, b: Vec3, s: number): void {
  a[0] += b[0] * s;
  a[1] += b[1] * s;
  a[2] += b[2] * s;
}

function tangentBasis(up: Vec3): { east: Vec3; north: Vec3 } {
  const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const east = normalize(vec3(
    up[1] * ref[2] - up[2] * ref[1],
    up[2] * ref[0] - up[0] * ref[2],
    up[0] * ref[1] - up[1] * ref[0],
  ));
  const north = normalize(vec3(
    up[1] * east[2] - up[2] * east[1],
    up[2] * east[0] - up[0] * east[2],
    up[0] * east[1] - up[1] * east[0],
  ));
  return { east, north };
}

function lookClear(world: World, eye: Vec3, look: Vec3, dist: number): boolean {
  for (let t = 0.6; t < dist; t += 0.35) {
    const id = world.get(
      Math.floor(eye[0] + look[0] * t),
      Math.floor(eye[1] + look[1] * t),
      Math.floor(eye[2] + look[2] * t),
    );
    if (id !== Block.Air && id !== Block.Cloud) return false;
  }
  return true;
}

function bestClearLook(world: World, eye: Vec3, up: Vec3): Vec3 {
  const { east, north } = tangentBasis(up);
  let best = north;
  let bestScore = -1e9;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const look = normalize(vec3(
      north[0] * Math.cos(a) + east[0] * Math.sin(a) - up[0] * 0.12,
      north[1] * Math.cos(a) + east[1] * Math.sin(a) - up[1] * 0.12,
      north[2] * Math.cos(a) + east[2] * Math.sin(a) - up[2] * 0.12,
    ));
    if (!lookClear(world, eye, look, 5.5)) continue;
    let trees = 0;
    for (let t = 8; t < 20; t += 1.2) {
      const px = Math.floor(eye[0] + look[0] * t);
      const py = Math.floor(eye[1] + look[1] * t);
      const pz = Math.floor(eye[2] + look[2] * t);
      for (let o = -2; o <= 2; o++) {
        if (world.get(px + o, py, pz) === Block.Leaves) trees++;
        if (world.get(px, py + o, pz) === Block.Leaves) trees++;
        if (world.get(px, py, pz + o) === Block.Leaves) trees++;
      }
    }
    if (trees > bestScore) {
      bestScore = trees;
      best = look;
    }
  }
  return best;
}

function bestOceanLook(world: World, eye: Vec3, up: Vec3): Vec3 {
  const { east, north } = tangentBasis(up);
  let best = east;
  let bestScore = -1e9;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const look = normalize(vec3(
      north[0] * Math.cos(a) + east[0] * Math.sin(a) - up[0] * 0.08,
      north[1] * Math.cos(a) + east[1] * Math.sin(a) - up[1] * 0.08,
      north[2] * Math.cos(a) + east[2] * Math.sin(a) - up[2] * 0.08,
    ));
    if (!lookClear(world, eye, look, 6)) continue;
    let open = 0;
    for (let t = 4; t < 22; t += 1) {
      const px = Math.floor(eye[0] + look[0] * t);
      const py = Math.floor(eye[1] + look[1] * t);
      const pz = Math.floor(eye[2] + look[2] * t);
      const id = world.get(px, py, pz);
      if (id === Block.Air || id === Block.Sand) open++;
      if (id === Block.Grass || id === Block.Leaves) open -= 2;
    }
    if (open > bestScore) {
      bestScore = open;
      best = look;
    }
  }
  return best;
}
