import { hash3 } from "./math";
import { BLOCK_COLOR, BLOCK_TOP, Block, isOpaque } from "./voxels";
import { CHUNK, World } from "./world";

export const VERTEX_FLOATS = 10; // pos3 + n3 + color3 + ao1

export type ChunkMesh = {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
};

const AO_STRENGTH = 0.72;

function jitter(x: number, y: number, z: number, t: number): number {
  return (hash3(x * 3 + t * 17, y * 7, z * 11) - 0.5) * 0.08;
}

function faceColor(
  id: number,
  nx: number,
  ny: number,
  nz: number,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const top = ny > 0.5;
  const base = top ? BLOCK_TOP[id]! : BLOCK_COLOR[id]!;
  let r = base[0] + jitter(x, y, z, 1);
  let g = base[1] + jitter(x, y, z, 2);
  let b = base[2] + jitter(x, y, z, 3);
  if (id === Block.Leaves) {
    r += jitter(x + 9, y, z, 4) * 1.4;
    g += jitter(x, y + 9, z, 5) * 1.8;
  }
  if (id === Block.Grass && !top) {
    r = r * 0.55 + BLOCK_COLOR[Block.Dirt]![0] * 0.45;
    g = g * 0.55 + BLOCK_COLOR[Block.Dirt]![1] * 0.45;
    b = b * 0.55 + BLOCK_COLOR[Block.Dirt]![2] * 0.45;
  }
  // Slight directional bake so faces read even before lighting.
  const wrap = 1 + nx * 0.03 + nz * 0.02 - (ny < 0 ? 0.08 : 0);
  return [Math.max(0, r * wrap), Math.max(0, g * wrap), Math.max(0, b * wrap)];
}

function vertexAO(s1: boolean, s2: boolean, c: boolean): number {
  if (s1 && s2) return 0;
  const occ = (s1 ? 1 : 0) + (s2 ? 1 : 0) + (c ? 1 : 0);
  return (3 - occ) / 3;
}

/**
 * Greedy meshing (0fps) with Minecraft-style corner AO.
 * Chunk-local, but samples the world so faces cull across borders.
 */
export function meshChunk(world: World, cx: number, cy: number, cz: number): ChunkMesh | null {
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const z0 = cz * CHUNK;

  let vcount = 0;
  let icount = 0;
  let verts = new Float32Array(CHUNK * CHUNK * CHUNK * 24);
  let idx = new Uint32Array(CHUNK * CHUNK * CHUNK * 6);

  const ensure = (addV: number, addI: number) => {
    if (vcount + addV > verts.length) {
      const n = new Float32Array(verts.length * 2);
      n.set(verts);
      verts = n;
    }
    if (icount + addI > idx.length) {
      const n = new Uint32Array(idx.length * 2);
      n.set(idx);
      idx = n;
    }
  };

  const dims = [CHUNK, CHUNK, CHUNK];

  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const x = [0, 0, 0];
    const q = [0, 0, 0];
    q[axis] = 1;
    const mask = new Int16Array(dims[u]! * dims[v]!);
    const aoMask = new Uint8Array(dims[u]! * dims[v]! * 4);

    for (x[axis] = -1; x[axis]! < dims[axis]!; ) {
      let n = 0;
      for (x[v] = 0; x[v]! < dims[v]!; x[v]++) {
        for (x[u] = 0; x[u]! < dims[u]!; x[u]++) {
          const a = world.get(x0 + x[0]!, y0 + x[1]!, z0 + x[2]!);
          const b = world.get(x0 + x[0]! + q[0]!, y0 + x[1]! + q[1]!, z0 + x[2]! + q[2]!);
          const aO = isOpaque(a);
          const bO = isOpaque(b);
          if (aO === bO) {
            mask[n++] = 0;
            continue;
          }
          const dir = aO ? 1 : -1;
          const id = aO ? a : b;
          mask[n] = dir * id;
          const voxelX = aO ? x0 + x[0]! : x0 + x[0]! + q[0]!;
          const voxelY = aO ? y0 + x[1]! : y0 + x[1]! + q[1]!;
          const voxelZ = aO ? y0 + x[2]! : y0 + x[2]! + q[2]!;
          writeAO(world, aoMask, n, axis, dir, voxelX, voxelY, voxelZ, u, v);
          n++;
        }
      }
      x[axis]++;

      n = 0;
      for (let j = 0; j < dims[v]!; j++) {
        for (let i = 0; i < dims[u]!; ) {
          const type = mask[n]!;
          if (type === 0) {
            i++;
            n++;
            continue;
          }
          const ao0 = aoMask[n * 4]!;
          const ao1 = aoMask[n * 4 + 1]!;
          const ao2 = aoMask[n * 4 + 2]!;
          const ao3 = aoMask[n * 4 + 3]!;

          let w = 1;
          while (i + w < dims[u]! && mask[n + w] === type && sameAO(aoMask, n + w, ao0, ao1, ao2, ao3)) {
            w++;
          }
          let h = 1;
          outer: while (j + h < dims[v]!) {
            for (let k = 0; k < w; k++) {
              const m = n + k + h * dims[u]!;
              if (mask[m] !== type || !sameAO(aoMask, m, ao0, ao1, ao2, ao3)) break outer;
            }
            h++;
          }

          x[u] = i;
          x[v] = j;
          const du = [0, 0, 0];
          const dv = [0, 0, 0];
          du[u] = w;
          dv[v] = h;

          const dir = type > 0 ? 1 : -1;
          const id = Math.abs(type);
          const nx = axis === 0 ? dir : 0;
          const ny = axis === 1 ? dir : 0;
          const nz = axis === 2 ? dir : 0;

          const p0 = [x0 + x[0]!, y0 + x[1]!, z0 + x[2]!];
          if (dir < 0) {
            p0[axis]! += 1;
          }

          const c = faceColor(id, nx, ny, nz, p0[0]!, p0[1]!, p0[2]!);

          // Quad corners in u/v. AO packing: 0=(u0,v0), 1=(u1,v0), 2=(u1,v1), 3=(u0,v1)
          const corners = [
            p0,
            [p0[0]! + du[0]!, p0[1]! + du[1]!, p0[2]! + du[2]!],
            [p0[0]! + du[0]! + dv[0]!, p0[1]! + du[1]! + dv[1]!, p0[2]! + du[2]! + dv[2]!],
            [p0[0]! + dv[0]!, p0[1]! + dv[1]!, p0[2]! + dv[2]!],
          ];
          const aos = [
            aoToFloat(ao0),
            aoToFloat(ao1),
            aoToFloat(ao2),
            aoToFloat(ao3),
          ];

          ensure(VERTEX_FLOATS * 4, 6);
          const base = vcount / VERTEX_FLOATS;
          for (let ci = 0; ci < 4; ci++) {
            const p = corners[ci]!;
            const o = vcount;
            verts[o] = p[0]!;
            verts[o + 1] = p[1]!;
            verts[o + 2] = p[2]!;
            verts[o + 3] = nx;
            verts[o + 4] = ny;
            verts[o + 5] = nz;
            verts[o + 6] = c[0];
            verts[o + 7] = c[1];
            verts[o + 8] = c[2];
            verts[o + 9] = aos[ci]!;
            vcount += VERTEX_FLOATS;
          }

          // Flip diagonal based on AO to reduce interpolation artifacts.
          const flip = aos[0]! + aos[2]! > aos[1]! + aos[3]!;
          const winding = dir > 0;
          if (winding) {
            if (flip) {
              idx[icount++] = base + 0;
              idx[icount++] = base + 3;
              idx[icount++] = base + 1;
              idx[icount++] = base + 1;
              idx[icount++] = base + 3;
              idx[icount++] = base + 2;
            } else {
              idx[icount++] = base + 0;
              idx[icount++] = base + 3;
              idx[icount++] = base + 2;
              idx[icount++] = base + 0;
              idx[icount++] = base + 2;
              idx[icount++] = base + 1;
            }
          } else if (flip) {
            idx[icount++] = base + 0;
            idx[icount++] = base + 1;
            idx[icount++] = base + 3;
            idx[icount++] = base + 1;
            idx[icount++] = base + 2;
            idx[icount++] = base + 3;
          } else {
            idx[icount++] = base + 0;
            idx[icount++] = base + 1;
            idx[icount++] = base + 2;
            idx[icount++] = base + 0;
            idx[icount++] = base + 2;
            idx[icount++] = base + 3;
          }

          for (let dh = 0; dh < h; dh++) {
            for (let dw = 0; dw < w; dw++) {
              mask[n + dw + dh * dims[u]!] = 0;
            }
          }
          i += w;
          n += w;
        }
      }
    }
  }

  if (icount === 0) return null;
  return {
    vertices: verts.subarray(0, vcount),
    indices: idx.subarray(0, icount),
    vertexCount: vcount / VERTEX_FLOATS,
    indexCount: icount,
  };
}

function aoToFloat(packed: number): number {
  const t = packed / 3;
  return 1 - AO_STRENGTH + AO_STRENGTH * t;
}

function sameAO(
  ao: Uint8Array,
  b: number,
  a0: number,
  a1: number,
  a2: number,
  a3: number,
): boolean {
  return ao[b * 4] === a0 && ao[b * 4 + 1] === a1 && ao[b * 4 + 2] === a2 && ao[b * 4 + 3] === a3;
}

function writeAO(
  world: World,
  out: Uint8Array,
  n: number,
  axis: number,
  dir: number,
  vx: number,
  vy: number,
  vz: number,
  u: number,
  v: number,
): void {
  // Offset onto the face plane (the empty side).
  const fx = vx + (axis === 0 ? dir : 0);
  const fy = vy + (axis === 1 ? dir : 0);
  const fz = vz + (axis === 2 ? dir : 0);
  const du = [0, 0, 0];
  const dv = [0, 0, 0];
  du[u] = 1;
  dv[v] = 1;

  // Four corners of the face in +u/+v.
  // Corner offsets: (0,0), (1,0), (1,1), (0,1)
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (let c = 0; c < 4; c++) {
    // Corners live at integer face vertices. For voxel at vx and face along +axis,
    // u0v0 is the min-u min-v corner of that voxel.
    const ou = corners[c]![0]!;
    const ov = corners[c]![1]!;
    const sideU = opaqueOffset(world, fx, fy, fz, du, ou === 0 ? -1 : 1);
    const sideV = opaqueOffset(world, fx, fy, fz, dv, ov === 0 ? -1 : 1);
    const corner = opaqueOffset2(world, fx, fy, fz, du, ou === 0 ? -1 : 1, dv, ov === 0 ? -1 : 1);
    const ao = vertexAO(sideU, sideV, corner);
    out[n * 4 + c] = Math.round(ao * 3);
  }
}

function opaqueOffset(world: World, x: number, y: number, z: number, d: number[], s: number): boolean {
  return world.opaque(x + d[0]! * s, y + d[1]! * s, z + d[2]! * s);
}

function opaqueOffset2(
  world: World,
  x: number,
  y: number,
  z: number,
  d0: number[],
  s0: number,
  d1: number[],
  s1: number,
): boolean {
  return world.opaque(x + d0[0]! * s0 + d1[0]! * s1, y + d0[1]! * s0 + d1[1]! * s1, z + d0[2]! * s0 + d1[2]! * s1);
}
