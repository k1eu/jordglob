/** 3D simplex / value-fbm noise, seeded. */

const GRAD = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash(ix: number, iy: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1442968193) ^ Math.imul(seed, 198491317);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}

function gradDot(h: number, x: number, y: number, z: number): number {
  const g = GRAD[h % 12];
  return g[0] * x + g[1] * y + g[2] * z;
}

/** Classic Perlin 3D, roughly in [-1, 1]. */
export function perlin3(x: number, y: number, z: number, seed = 1): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);

  const n000 = gradDot(hash(x0, y0, z0, seed), fx, fy, fz);
  const n100 = gradDot(hash(x0 + 1, y0, z0, seed), fx - 1, fy, fz);
  const n010 = gradDot(hash(x0, y0 + 1, z0, seed), fx, fy - 1, fz);
  const n110 = gradDot(hash(x0 + 1, y0 + 1, z0, seed), fx - 1, fy - 1, fz);
  const n001 = gradDot(hash(x0, y0, z0 + 1, seed), fx, fy, fz - 1);
  const n101 = gradDot(hash(x0 + 1, y0, z0 + 1, seed), fx - 1, fy, fz - 1);
  const n011 = gradDot(hash(x0, y0 + 1, z0 + 1, seed), fx, fy - 1, fz - 1);
  const n111 = gradDot(hash(x0 + 1, y0 + 1, z0 + 1, seed), fx - 1, fy - 1, fz - 1);

  const x00 = lerp(n000, n100, u);
  const x10 = lerp(n010, n110, u);
  const x01 = lerp(n001, n101, u);
  const x11 = lerp(n011, n111, u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

export function fbm3(
  x: number,
  y: number,
  z: number,
  seed: number,
  octaves = 5,
  lacunarity = 2,
  gain = 0.5,
): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin3(x * freq, y * freq, z * freq, seed + i * 1013);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / (norm || 1);
}

export function ridged3(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(perlin3(x * freq, y * freq, z * freq, seed + i * 1721));
    const r = n * n * prev;
    prev = n;
    sum += amp * r;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / (norm || 1);
}
