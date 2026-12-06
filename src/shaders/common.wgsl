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
