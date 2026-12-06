import { CENTER, SEA_LEVEL } from "./world";

/** Cube-sphere water surface (static mesh; waves live in the vertex shader). */
export function buildWaterMesh(res = 96): { vertices: Float32Array; indices: Uint32Array } {
  const faces: [number, number, number][] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  const verts: number[] = [];
  const idx: number[] = [];

  for (const n of faces) {
    const axis = Math.abs(n[0]) > 0.5 ? 0 : Math.abs(n[1]) > 0.5 ? 1 : 2;
    const u = [(axis + 1) % 3, (axis + 2) % 3];
    const base = verts.length / 3;
    for (let j = 0; j <= res; j++) {
      for (let i = 0; i <= res; i++) {
        const cube = [0, 0, 0];
        cube[axis] = n[axis]!;
        cube[u[0]!] = (i / res) * 2 - 1;
        cube[u[1]!] = (j / res) * 2 - 1;
        // cube-to-sphere
        const x = cube[0]!;
        const y = cube[1]!;
        const z = cube[2]!;
        const x2 = x * x;
        const y2 = y * y;
        const z2 = z * z;
        const sx = x * Math.sqrt(1 - y2 / 2 - z2 / 2 + (y2 * z2) / 3);
        const sy = y * Math.sqrt(1 - z2 / 2 - x2 / 2 + (z2 * x2) / 3);
        const sz = z * Math.sqrt(1 - x2 / 2 - y2 / 2 + (x2 * y2) / 3);
        verts.push(CENTER + sx * SEA_LEVEL, CENTER + sy * SEA_LEVEL, CENTER + sz * SEA_LEVEL);
      }
    }
    const flip = n[0]! + n[1]! + n[2]! < 0;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = base + i + j * (res + 1);
        const b = a + 1;
        const c = a + (res + 1);
        const d = c + 1;
        if (flip) {
          idx.push(a, c, b, b, c, d);
        } else {
          idx.push(a, b, c, b, d, c);
        }
      }
    }
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
