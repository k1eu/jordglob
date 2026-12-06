import {
  add,
  clamp,
  copy,
  cross,
  dist,
  dot,
  len,
  madd,
  normalize,
  rotateAround,
  scale,
  sub,
  transport,
  vec3,
  type Vec3,
} from "./math";
import { Block, HOTBAR, isBreakable, isSolid } from "./voxels";
import { CENTER, World } from "./world";

const EYE = 1.52;
const RADIUS = 0.28;
const HEIGHT = 1.62;
const WALK = 6.4;
const SPRINT = 10.2;
const FLY = 28;
const FLY_FAST = 56;
const GRAVITY = 28;
const JUMP = 9.4;
const MOUSE = 0.00205;

export class Player {
  pos: Vec3 = vec3();
  vel: Vec3 = vec3();
  up: Vec3 = vec3(0, 1, 0);
  forward: Vec3 = vec3(0, 0, -1);
  right: Vec3 = vec3(1, 0, 0);
  flying = false;
  onGround = false;
  hotbar = 0;
  yaw = 0;
  pitch = -0.12;

  eye(out: Vec3 = vec3()): Vec3 {
    return madd(this.pos, this.up, EYE, out);
  }

  look(out: Vec3 = vec3()): Vec3 {
    return copy(this.forward, out);
  }

  spawnAt(world: World): void {
    copy(world.spawn, this.pos);
    const up = normalize(sub(this.pos, vec3(CENTER, CENTER, CENTER)));
    copy(up, this.up);
    let f = copy(world.spawnLook);
    f = sub(f, scale(up, dot(f, up)));
    if (len(f) < 1e-4) {
      const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      f = cross(ref, up);
    }
    normalize(f, this.forward);
    normalize(cross(this.forward, this.up), this.right);
    const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const east = normalize(cross(ref, up));
    const north = normalize(cross(up, east));
    this.yaw = Math.atan2(dot(this.forward, east), dot(this.forward, north));
    this.vel = vec3();
    this.flying = false;
    this.pitch = -0.12;
  }

  applyLook(dx: number, dy: number): void {
    this.yaw -= dx * MOUSE;
    this.pitch = clamp(this.pitch + dy * MOUSE, -1.45, 1.45);
  }

  selected(): Block {
    return HOTBAR[this.hotbar] ?? Block.Stone;
  }

  update(
    world: World,
    dt: number,
    input: {
      x: number;
      z: number;
      jump: boolean;
      sprint: boolean;
      crouch: boolean;
    },
  ): void {
    const planet = vec3(CENTER, CENTER, CENTER);
    const newUp = normalize(sub(this.pos, planet));
    transport(this.forward, this.up, newUp, this.forward);
    copy(newUp, this.up);

    // Rebuild camera from yaw/pitch relative to planet up.
    const ref: Vec3 = Math.abs(this.up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const east = normalize(cross(ref, this.up));
    const north = normalize(cross(this.up, east));
    let fwd = add(scale(north, Math.cos(this.yaw)), scale(east, Math.sin(this.yaw)));
    fwd = rotateAround(fwd, this.rightFrom(fwd), this.pitch);
    fwd = sub(fwd, scale(this.up, dot(fwd, this.up) * 0)); // keep pitch
    normalize(fwd, this.forward);
    normalize(cross(this.forward, this.up), this.right);

    const wish = vec3();
    const tangentF = normalize(sub(this.forward, scale(this.up, dot(this.forward, this.up))));
    madd(wish, tangentF, input.z, wish);
    madd(wish, this.right, input.x, wish);

    if (this.flying) {
      const speed = input.sprint ? FLY_FAST : FLY;
      if (len(wish) > 0) normalize(wish, wish);
      const fly = scale(wish, speed);
      madd(fly, this.up, (input.jump ? 1 : 0) * speed - (input.crouch ? 1 : 0) * speed, fly);
      // Also allow moving along look when WASD pressed so flying into space feels good.
      if (input.z !== 0) madd(fly, this.forward, input.z * speed * 0.35, fly);
      this.vel = fly;
    } else {
      const speed = input.sprint ? SPRINT : WALK;
      if (len(wish) > 0) {
        normalize(wish, wish);
        const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
        const target = scale(wish, speed);
        const blend = 1 - Math.exp(-dt * 18);
        const nh = add(horiz, scale(sub(target, horiz), blend));
        const vu = dot(this.vel, this.up);
        this.vel = madd(nh, this.up, vu);
      } else {
        const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
        const damp = Math.exp(-dt * 12);
        const vu = dot(this.vel, this.up);
        this.vel = madd(scale(horiz, damp), this.up, vu);
      }
      this.vel = madd(this.vel, this.up, -GRAVITY * dt);
      if (this.onGround && input.jump) {
        const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
        this.vel = madd(horiz, this.up, JUMP);
        this.onGround = false;
      }
    }

    this.integrate(world, dt);
  }

  private rightFrom(fwd: Vec3): Vec3 {
    const r = cross(fwd, this.up);
    if (len(r) < 1e-5) return copy(this.right);
    return normalize(r);
  }

  private integrate(world: World, dt: number): void {
    const steps = Math.max(1, Math.ceil(len(this.vel) * dt / 0.2));
    const h = dt / steps;
    this.onGround = false;
    for (let s = 0; s < steps; s++) {
      madd(this.pos, this.vel, h, this.pos);
      this.collide(world);
    }
    // Soft clamp inside the world cube.
    this.pos[0] = clamp(this.pos[0], 1.2, world.size - 2.2);
    this.pos[1] = clamp(this.pos[1], 1.2, world.size - 2.2);
    this.pos[2] = clamp(this.pos[2], 1.2, world.size - 2.2);
  }

  private collide(world: World): void {
    const planet = vec3(CENTER, CENTER, CENTER);
    copy(normalize(sub(this.pos, planet)), this.up);
    const feet = this.pos;
    const samples = 3;
    for (let i = 0; i < samples; i++) {
      const t = (i / (samples - 1)) * HEIGHT;
      const c = madd(feet, this.up, t);
      this.pushSphere(world, c, RADIUS);
    }
    // Ground probe
    const probe = madd(feet, this.up, 0.08);
    const hit = world.raycast(probe, scale(this.up, -1), 0.42);
    if (hit && hit.dist < 0.38) {
      this.onGround = true;
      const vu = dot(this.vel, this.up);
      if (vu < 0) {
        this.vel = sub(this.vel, scale(this.up, vu));
      }
      if (!this.flying) madd(this.pos, this.up, 0.32 - hit.dist, this.pos);
    }
  }

  private pushSphere(world: World, center: Vec3, radius: number): void {
    const x0 = Math.floor(center[0] - radius);
    const y0 = Math.floor(center[1] - radius);
    const z0 = Math.floor(center[2] - radius);
    const x1 = Math.floor(center[0] + radius);
    const y1 = Math.floor(center[1] + radius);
    const z1 = Math.floor(center[2] + radius);
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (!isSolid(world.get(x, y, z))) continue;
          const cx = clamp(center[0], x, x + 1);
          const cy = clamp(center[1], y, y + 1);
          const cz = clamp(center[2], z, z + 1);
          const dx = center[0] - cx;
          const dy = center[1] - cy;
          const dz = center[2] - cz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= radius * radius || d2 < 1e-10) {
            if (d2 < 1e-10) {
              madd(this.pos, this.up, 0.04, this.pos);
            }
            continue;
          }
          const d = Math.sqrt(d2);
          const push = (radius - d) / d;
          this.pos[0] += dx * push;
          this.pos[1] += dy * push;
          this.pos[2] += dz * push;
          // Cancel velocity into the voxel.
          const n = vec3(dx / d, dy / d, dz / d);
          const vn = dot(this.vel, n);
          if (vn < 0) madd(this.vel, n, -vn, this.vel);
        }
      }
    }
  }

  overlapsBlock(x: number, y: number, z: number): boolean {
    const p0 = this.pos;
    const p1 = madd(this.pos, this.up, HEIGHT);
    const closest = vec3(
      clamp((p0[0] + p1[0]) * 0.5, x, x + 1),
      clamp((p0[1] + p1[1]) * 0.5, y, y + 1),
      clamp((p0[2] + p1[2]) * 0.5, z, z + 1),
    );
    return dist(closest, p0) < RADIUS + 0.4 || dist(closest, p1) < RADIUS + 0.4;
  }
}

export function tryDig(world: World, player: Player): boolean {
  const eye = player.eye();
  const hit = world.raycast(eye, player.look(), 8);
  if (!hit) return false;
  if (player.overlapsBlock(hit.x, hit.y, hit.z)) return false;
  const id = world.get(hit.x, hit.y, hit.z);
  if (!isBreakable(id)) return false;
  return world.set(hit.x, hit.y, hit.z, Block.Air);
}

export function tryPlace(world: World, player: Player): boolean {
  const eye = player.eye();
  const hit = world.raycast(eye, player.look(), 8);
  if (!hit) return false;
  if (player.overlapsBlock(hit.px, hit.py, hit.pz)) return false;
  if (world.get(hit.px, hit.py, hit.pz) !== Block.Air) return false;
  return world.set(hit.px, hit.py, hit.pz, player.selected());
}

export function altitude(player: Player): number {
  return len(sub(player.pos, vec3(CENTER, CENTER, CENTER))) - 52.15;
}
