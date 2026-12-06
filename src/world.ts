import { vec3, type Vec3 } from "./math";
import { Block, isOpaque, isSolid } from "./voxels";

export const SIZE = 128;
export const CHUNK = 16;
export const CHUNKS = SIZE / CHUNK;
export const CENTER = (SIZE - 1) * 0.5;
export const SEA_LEVEL = 52.15;
export const INNER_RADIUS = 34;
export const OUTER_RADIUS = 63;
export const PLANET_RADIUS = SEA_LEVEL;

export type Edit = { x: number; y: number; z: number; t: number };

export type Hit = {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
  dist: number;
};

export class World {
  readonly size = SIZE;
  readonly seed: number;
  readonly voxels: Uint8Array;
  readonly edits: Map<number, number> = new Map();
  spawn: Vec3 = vec3(CENTER, SEA_LEVEL + 8, CENTER);
  spawnLook: Vec3 = vec3(1, 0, 0);
  coast: Vec3 = vec3(CENTER, SEA_LEVEL + 4, CENTER);
  coastLook: Vec3 = vec3(1, 0, 0);

  constructor(seed: number, voxels: Uint8Array) {
    this.seed = seed;
    this.voxels = voxels;
  }

  index(x: number, y: number, z: number): number {
    return x + this.size * (y + this.size * z);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.size && y < this.size && z < this.size;
  }

  get(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return Block.Air;
    return this.voxels[this.index(x, y, z)]!;
  }

  set(x: number, y: number, z: number, t: number): boolean {
    if (!this.inBounds(x, y, z)) return false;
    const i = this.index(x, y, z);
    if (this.voxels[i] === t) return false;
    this.voxels[i] = t;
    this.edits.set(i, t);
    return true;
  }

  solid(x: number, y: number, z: number): boolean {
    return isSolid(this.get(x, y, z));
  }

  opaque(x: number, y: number, z: number): boolean {
    return isOpaque(this.get(x, y, z));
  }

  serializeEdits(): Edit[] {
    const out: Edit[] = [];
    for (const [i, t] of this.edits) {
      const x = i % this.size;
      const y = Math.floor(i / this.size) % this.size;
      const z = Math.floor(i / (this.size * this.size));
      out.push({ x, y, z, t });
    }
    return out;
  }

  applyEdits(edits: Edit[]): void {
    for (const e of edits) this.set(e.x, e.y, e.z, e.t);
  }

  /**
   * Amanatides & Woo DDA through the voxel grid.
   * Returns the first solid voxel and the last empty cell (placement).
   */
  raycast(origin: Vec3, dir: Vec3, maxDist = 8): Hit | null {
    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);

    const stepX = dir[0] > 0 ? 1 : dir[0] < 0 ? -1 : 0;
    const stepY = dir[1] > 0 ? 1 : dir[1] < 0 ? -1 : 0;
    const stepZ = dir[2] > 0 ? 1 : dir[2] < 0 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dir[0]) : 1e30;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dir[1]) : 1e30;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dir[2]) : 1e30;

    let tMaxX =
      stepX > 0 ? (x + 1 - origin[0]) * tDeltaX : stepX < 0 ? (origin[0] - x) * tDeltaX : 1e30;
    let tMaxY =
      stepY > 0 ? (y + 1 - origin[1]) * tDeltaY : stepY < 0 ? (origin[1] - y) * tDeltaY : 1e30;
    let tMaxZ =
      stepZ > 0 ? (z + 1 - origin[2]) * tDeltaZ : stepZ < 0 ? (origin[2] - z) * tDeltaZ : 1e30;

    let px = x;
    let py = y;
    let pz = z;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let t = 0;

    for (let i = 0; i < 256 && t <= maxDist; i++) {
      if (this.solid(x, y, z)) {
        return { x, y, z, px, py, pz, nx, ny, nz, dist: t };
      }
      px = x;
      py = y;
      pz = z;
      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          t = tMaxX;
          tMaxX += tDeltaX;
          x += stepX;
          nx = -stepX;
          ny = 0;
          nz = 0;
        } else {
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          z += stepZ;
          nx = 0;
          ny = 0;
          nz = -stepZ;
        }
      } else if (tMaxY < tMaxZ) {
        t = tMaxY;
        tMaxY += tDeltaY;
        y += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        z += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }
}

export function chunkKey(cx: number, cy: number, cz: number): number {
  return cx + CHUNKS * (cy + CHUNKS * cz);
}

export function worldToChunk(x: number): number {
  return Math.floor(x / CHUNK);
}
