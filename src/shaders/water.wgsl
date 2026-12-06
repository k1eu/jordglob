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
