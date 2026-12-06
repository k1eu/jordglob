export const UNIFORM_FLOATS = 64; // 256 bytes

export const COMMON = /* wgsl */ `
struct Uniforms {
  viewProj : mat4x4<f32>,
  camPos : vec3<f32>,
  time : f32,
  sunDir : vec3<f32>,
  planetRadius : f32,
  seaLevel : f32,
  innerRadius : f32,
  atmoRadius : f32,
  fovTan : f32,
  camRight : vec3<f32>,
  aspect : f32,
  camUp : vec3<f32>,
  _p0 : f32,
  camFwd : vec3<f32>,
  _p1 : f32,
  center : vec3<f32>,
  _p2 : f32,
};

@group(0) @binding(0) var<uniform> U : Uniforms;

const PI : f32 = 3.14159265359;

fn hash21(p : vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash33(p : vec3<f32>) -> vec3<f32> {
  var p3 = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

fn raySphere(ro : vec3<f32>, rd : vec3<f32>, r : f32) -> vec2<f32> {
  let b = dot(ro, rd);
  let c = dot(ro, ro) - r * r;
  let disc = b * b - c;
  if (disc < 0.0) { return vec2<f32>(-1.0, -1.0); }
  let s = sqrt(disc);
  return vec2<f32>(-b - s, -b + s);
}

fn atmoDensity(h : f32, H : f32) -> f32 {
  return exp(-max(h, 0.0) / H);
}

fn atmosphere(roWorld : vec3<f32>, rd : vec3<f32>, tScene : f32) -> vec3<f32> {
  let center = U.center;
  let ro = roWorld - center;
  let rP = U.planetRadius * 0.985;
  let rA = U.atmoRadius;
  var hit = raySphere(ro, rd, rA);
  if (hit.y < 0.0) { return vec3<f32>(0.0); }
  hit.x = max(hit.x, 0.0);
  var t1 = hit.y;
  if (tScene > 0.0) { t1 = min(t1, tScene); }
  if (t1 <= hit.x) { return vec3<f32>(0.0); }

  let sun = normalize(U.sunDir);
  let H = (rA - rP) * 0.32;
  let betaR = vec3<f32>(0.055, 0.13, 0.32);
  let betaM = vec3<f32>(0.07);

  let steps = 12;
  let stepLen = (t1 - hit.x) / f32(steps);
  var t = hit.x + stepLen * 0.5;
  var inscatter = vec3<f32>(0.0);
  var optical = vec3<f32>(0.0);

  for (var i = 0; i < steps; i++) {
    let p = ro + rd * t;
    let h = length(p) - rP;
    let dens = atmoDensity(h, H);
    let dt = dens * stepLen;
    optical += (betaR + betaM) * dt;

    // Light optical depth toward the sun.
    var lightT = 0.0;
    let sunHit = raySphere(p, sun, rA);
    if (sunHit.y > 0.0) {
      let planetBlock = raySphere(p, sun, rP);
      if (planetBlock.x < 0.0) {
        let ls = 6;
        let sl = sunHit.y / f32(ls);
        var lt = sl * 0.5;
        for (var j = 0; j < ls; j++) {
          let lp = p + sun * lt;
          lightT += atmoDensity(length(lp) - rP, H) * sl;
          lt += sl;
        }
      } else {
        lightT = 40.0;
      }
    } else {
      lightT = 40.0;
    }

    let trans = exp(-optical - (betaR + betaM) * lightT);
    let mu = dot(rd, sun);
    let mu2 = mu * mu;
    let phaseR = 0.059155 * (1.0 + mu2);
    let g = 0.76;
    let phaseM = 0.119366 * (1.0 - g * g) * (1.0 + mu2) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
    inscatter += trans * dens * (betaR * phaseR + betaM * phaseM) * stepLen;
    t += stepLen;
  }

  let sunDisc = smoothstep(0.9994, 0.99985, dot(rd, sun));
  let sunGlow = pow(max(dot(rd, sun), 0.0), 48.0) * 0.35;
  let transView = exp(-optical);
  let sunCol = vec3<f32>(1.0, 0.92, 0.75);
  inscatter += transView * sunCol * (sunDisc * 18.0 + sunGlow);
  return max(inscatter, vec3<f32>(0.0));
}

fn starfield(rd : vec3<f32>) -> f32 {
  let n = hash33(floor(rd * 220.0));
  let spark = step(0.973, n.x) * pow(hash21(n.xy), 6.0);
  return spark * 1.4;
}

fn aces(x : vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}
`;

export const SKY_WGSL = COMMON + /* wgsl */ `
struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VSOut {
  var o : VSOut;
  let x = f32(i32(vi & 1u) * 4 - 1);
  let y = f32(i32(vi >> 1u) * 4 - 1);
  o.pos = vec4<f32>(x, y, 1.0, 1.0);
  o.uv = vec2<f32>(x, y);
  return o;
}

@fragment
fn fs(i : VSOut) -> @location(0) vec4<f32> {
  let rd = normalize(U.camFwd + U.camRight * i.uv.x * U.fovTan * U.aspect + U.camUp * i.uv.y * U.fovTan);
  var col = atmosphere(U.camPos, rd, -1.0);
  let alt = length(U.camPos - U.center) - U.seaLevel;
  let space = smoothstep(18.0, 70.0, alt);
  col += vec3<f32>(starfield(rd) * mix(0.0, 1.0, space));
  let spaceCol = vec3<f32>(0.004, 0.006, 0.016);
  col = col + spaceCol * space;
  let zenith = clamp(dot(rd, normalize(U.camPos - U.center)) * -0.5 + 0.5, 0.0, 1.0);
  let groundSky = mix(vec3<f32>(0.55, 0.68, 0.82), vec3<f32>(0.12, 0.32, 0.72), zenith);
  col = mix(groundSky, col, 0.78) * (1.0 - space) + col * space;
  col = aces(col * 0.85);
  col = pow(col, vec3<f32>(1.0 / 2.2));
  return vec4<f32>(col, 1.0);
}
`;

export const TERRAIN_WGSL = COMMON + /* wgsl */ `
struct VSIn {
  @location(0) position : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) color : vec3<f32>,
  @location(3) ao : f32,
};

struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) world : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) color : vec3<f32>,
  @location(3) ao : f32,
};

@vertex
fn vs(input : VSIn) -> VSOut {
  var o : VSOut;
  o.pos = U.viewProj * vec4<f32>(input.position, 1.0);
  o.world = input.position;
  o.normal = input.normal;
  o.color = input.color;
  o.ao = input.ao;
  return o;
}

fn triplanarNoise(p : vec3<f32>) -> f32 {
  let n = hash33(floor(p * 6.4));
  let f = fract(p * 6.4);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(n.x, n.y, u.x) * 0.5 + mix(n.z, n.x, u.y) * 0.5;
}

@fragment
fn fs(i : VSOut) -> @location(0) vec4<f32> {
  let n = normalize(i.normal);
  let up = normalize(i.world - U.center);
  let sun = normalize(U.sunDir);
  let view = normalize(U.camPos - i.world);
  let dist = length(U.camPos - i.world);

  let grain = triplanarNoise(i.world) * 0.08;
  var albedo = max(i.color * (0.96 + grain), vec3<f32>(0.0));

  let wrap = max(dot(n, sun) * 0.5 + 0.5, 0.0);
  let ndl = max(dot(n, sun), 0.0);
  let hemi = mix(vec3<f32>(0.10, 0.08, 0.06), vec3<f32>(0.28, 0.40, 0.62), dot(n, up) * 0.5 + 0.5);
  let sunCol = vec3<f32>(1.0, 0.94, 0.82) * 0.95;
  let spec = pow(max(dot(n, normalize(sun + view)), 0.0), 32.0) * ndl * 0.06;
  let rim = pow(1.0 - max(dot(n, view), 0.0), 3.0) * 0.12 * vec3<f32>(0.40, 0.60, 1.0);

  var lit = albedo * (sunCol * (ndl * 0.85 + wrap * 0.12) + hemi * 0.42 * i.ao) + spec + rim * i.ao;
  lit *= mix(0.42, 1.0, i.ao);

  // Aerial perspective along the view ray, clipped at the surface.
  let fog = atmosphere(U.camPos, normalize(i.world - U.camPos), dist);
  let fogAmt = 1.0 - exp(-dist * 0.0062 * mix(1.0, 0.25, smoothstep(8.0, 50.0, length(U.camPos - U.center) - U.seaLevel)));
  lit = mix(lit, fog + lit * 0.15, clamp(fogAmt, 0.0, 0.82));
  lit += fog * 0.35;
  lit = aces(lit * 1.05);
  lit = pow(lit, vec3<f32>(1.0 / 2.2));
  return vec4<f32>(lit, 1.0);
}
`;

export const WATER_WGSL = COMMON + /* wgsl */ `
struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) world : vec3<f32>,
  @location(1) local : vec3<f32>,
};

@vertex
fn vs(@location(0) position : vec3<f32>) -> VSOut {
  var o : VSOut;
  let dir = normalize(position - U.center);
  let t = U.time;
  let wave = sin(dot(dir, vec3<f32>(18.0, 3.0, 11.0)) * 6.0 + t * 1.4) * 0.045
           + sin(dot(dir, vec3<f32>(-9.0, 2.0, 17.0)) * 11.0 + t * 1.9) * 0.022
           + sin(dot(dir, vec3<f32>(4.0, 13.0, -7.0)) * 4.2 + t * 0.7) * 0.03;
  let p = U.center + dir * (U.seaLevel + wave);
  o.pos = U.viewProj * vec4<f32>(p, 1.0);
  o.world = p;
  o.local = dir;
  return o;
}

@fragment
fn fs(i : VSOut) -> @location(0) vec4<f32> {
  let dir = normalize(i.local);
  let t = U.time;
  // Analytic-ish normal from wave gradient on the sphere.
  let e = 0.002;
  let d1 = normalize(dir + U.camRight * e);
  let d2 = normalize(dir + U.camUp * e);
  let w0 = sin(dot(dir, vec3<f32>(18.0, 3.0, 11.0)) * 6.0 + t * 1.4) * 0.045
         + sin(dot(dir, vec3<f32>(-9.0, 2.0, 17.0)) * 11.0 + t * 1.9) * 0.022;
  let w1 = sin(dot(d1, vec3<f32>(18.0, 3.0, 11.0)) * 6.0 + t * 1.4) * 0.045
         + sin(dot(d1, vec3<f32>(-9.0, 2.0, 17.0)) * 11.0 + t * 1.9) * 0.022;
  let w2 = sin(dot(d2, vec3<f32>(18.0, 3.0, 11.0)) * 6.0 + t * 1.4) * 0.045
         + sin(dot(d2, vec3<f32>(-9.0, 2.0, 17.0)) * 11.0 + t * 1.9) * 0.022;
  let p0 = U.center + dir * (U.seaLevel + w0);
  let p1 = U.center + d1 * (U.seaLevel + w1);
  let p2 = U.center + d2 * (U.seaLevel + w2);
  var n = normalize(cross(p1 - p0, p2 - p0));
  if (dot(n, U.camPos - i.world) < 0.0) { n = -n; }

  let sun = normalize(U.sunDir);
  let view = normalize(U.camPos - i.world);
  let ndv = max(dot(n, view), 0.0);
  let fresnel = mix(0.04, 1.0, pow(1.0 - ndv, 5.0));
  let rd = reflect(-view, n);
  let sky = atmosphere(i.world + n * 0.2, rd, -1.0);
  let spec = pow(max(dot(rd, sun), 0.0), 120.0) * 2.2;
  let deep = vec3<f32>(0.015, 0.07, 0.12);
  let shallow = vec3<f32>(0.05, 0.28, 0.32);
  let nds = max(dot(n, sun), 0.0);
  let water = mix(deep, shallow, 0.35 + nds * 0.25);
  var col = mix(water, sky, fresnel * 0.85);
  col += vec3<f32>(1.0, 0.95, 0.8) * spec;
  let dist = length(U.camPos - i.world);
  let fog = atmosphere(U.camPos, normalize(i.world - U.camPos), dist);
  col = mix(col, col + fog, 0.25);
  col += fog * 0.2;
  col = aces(col * 0.9);
  col = pow(col, vec3<f32>(1.0 / 2.2));
  let alpha = mix(0.72, 0.92, fresnel);
  return vec4<f32>(col, alpha);
}
`;

export const TONEMAP_WGSL = COMMON + /* wgsl */ `
@group(0) @binding(1) var hdrTex : texture_2d<f32>;

struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VSOut {
  var o : VSOut;
  let x = f32(i32(vi & 1u) * 4 - 1);
  let y = f32(i32(vi >> 1u) * 4 - 1);
  o.pos = vec4<f32>(x, y, 0.0, 1.0);
  o.uv = vec2<f32>(x * 0.5 + 0.5, 1.0 - (y * 0.5 + 0.5));
  return o;
}

@fragment
fn fs(i : VSOut) -> @location(0) vec4<f32> {
  let dims = vec2<f32>(textureDimensions(hdrTex));
  let px = vec2<i32>(clamp(i.uv, vec2<f32>(0.0), vec2<f32>(0.999)) * dims);
  let hdr = textureLoad(hdrTex, px, 0).rgb;
  var col = aces(hdr * 0.85);
  col = pow(col, vec3<f32>(1.0 / 2.2));
  let d = distance(i.uv, vec2<f32>(0.5));
  col *= 1.0 - d * d * 0.18;
  return vec4<f32>(col, 1.0);
}
`;
