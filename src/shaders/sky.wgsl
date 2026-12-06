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
