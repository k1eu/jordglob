export type Vec3 = [number, number, number];
export type Mat4 = Float32Array;

export const EPSILON = 1e-8;

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return [x, y, z];
}

export function copy(a: Vec3, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
}

export function setV(out: Vec3, x: number, y: number, z: number): Vec3 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

export function add(a: Vec3, b: Vec3, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0] + b[0];
  out[1] = a[1] + b[1];
  out[2] = a[2] + b[2];
  return out;
}

export function sub(a: Vec3, b: Vec3, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0] - b[0];
  out[1] = a[1] - b[1];
  out[2] = a[2] - b[2];
  return out;
}

export function scale(a: Vec3, s: number, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0] * s;
  out[1] = a[1] * s;
  out[2] = a[2] * s;
  return out;
}

export function madd(a: Vec3, b: Vec3, s: number, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0] + b[0] * s;
  out[1] = a[1] + b[1] * s;
  out[2] = a[2] + b[2] * s;
  return out;
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3, out: Vec3 = vec3()): Vec3 {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

export function len2(a: Vec3): number {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

export function len(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: Vec3, out: Vec3 = vec3()): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (l < EPSILON) {
    out[0] = 0;
    out[1] = 1;
    out[2] = 0;
    return out;
  }
  const inv = 1 / l;
  out[0] = a[0] * inv;
  out[1] = a[1] * inv;
  out[2] = a[2] * inv;
  return out;
}

export function lerp(a: Vec3, b: Vec3, t: number, out: Vec3 = vec3()): Vec3 {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

export function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function sign(x: number): number {
  return x < 0 ? -1 : x > 0 ? 1 : 0;
}

/** Rotate `v` by the shortest rotation that takes `from` to `to`. */
export function transport(v: Vec3, from: Vec3, to: Vec3, out: Vec3 = vec3()): Vec3 {
  const c = dot(from, to);
  const axis = cross(from, to);
  const s = len(axis);
  if (s < 1e-6) {
    if (c > 0) return copy(v, out);
    const ref: Vec3 = Math.abs(from[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const n = normalize(cross(from, ref));
    return madd(scale(v, -1), n, 2 * dot(n, v), out);
  }
  const k = normalize(axis);
  // Rodrigues
  const vd = dot(k, v);
  const kxv = cross(k, v);
  out[0] = v[0] * c + kxv[0] * s + k[0] * vd * (1 - c);
  out[1] = v[1] * c + kxv[1] * s + k[1] * vd * (1 - c);
  out[2] = v[2] * c + kxv[2] * s + k[2] * vd * (1 - c);
  return out;
}

export function rotateAround(v: Vec3, axis: Vec3, angle: number, out: Vec3 = vec3()): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const vd = dot(axis, v);
  const axv = cross(axis, v);
  out[0] = v[0] * c + axv[0] * s + axis[0] * vd * (1 - c);
  out[1] = v[1] * c + axv[1] * s + axis[1] * vd * (1 - c);
  out[2] = v[2] * c + axv[2] * s + axis[2] * vd * (1 - c);
  return out;
}

export function mat4(): Mat4 {
  return new Float32Array(16);
}

export function identity(out: Mat4 = mat4()): Mat4 {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

export function perspective(fovy: number, aspect: number, near: number, far: number, out: Mat4 = mat4()): Mat4 {
  // WebGPU clip space: Z in [0, 1], right-handed, camera looks down -Z.
  const f = 1 / Math.tan(fovy / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = far / (near - far);
  out[11] = -1;
  out[14] = (far * near) / (near - far);
  return out;
}

export function lookAt(eye: Vec3, target: Vec3, up: Vec3, out: Mat4 = mat4()): Mat4 {
  const zx = eye[0] - target[0];
  const zy = eye[1] - target[1];
  const zz = eye[2] - target[2];
  let zl = Math.hypot(zx, zy, zz) || 1;
  const z0 = zx / zl;
  const z1 = zy / zl;
  const z2 = zz / zl;
  let x0 = up[1] * z2 - up[2] * z1;
  let x1 = up[2] * z0 - up[0] * z2;
  let x2 = up[0] * z1 - up[1] * z0;
  let xl = Math.hypot(x0, x1, x2);
  if (xl < EPSILON) {
    x0 = 1;
    x1 = 0;
    x2 = 0;
    xl = 1;
  }
  x0 /= xl;
  x1 /= xl;
  x2 /= xl;
  const y0 = z1 * x2 - z2 * x1;
  const y1 = z2 * x0 - z0 * x2;
  const y2 = z0 * x1 - z1 * x0;
  out[0] = x0;
  out[1] = y0;
  out[2] = z0;
  out[3] = 0;
  out[4] = x1;
  out[5] = y1;
  out[6] = z1;
  out[7] = 0;
  out[8] = x2;
  out[9] = y2;
  out[10] = z2;
  out[11] = 0;
  out[12] = -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]);
  out[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]);
  out[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]);
  out[15] = 1;
  return out;
}

export function multiply(a: Mat4, b: Mat4, out: Mat4 = mat4()): Mat4 {
  const o = out === a || out === b ? new Float32Array(16) : out;
  for (let i = 0; i < 4; i++) {
    const i4 = i * 4;
    const b0 = b[i4];
    const b1 = b[i4 + 1];
    const b2 = b[i4 + 2];
    const b3 = b[i4 + 3];
    o[i4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    o[i4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    o[i4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    o[i4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  if (o !== out) out.set(o);
  return out;
}

export function hash3(x: number, y: number, z: number): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1442968193);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
