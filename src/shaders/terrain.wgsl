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
