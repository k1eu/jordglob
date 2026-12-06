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
    this.unstick(world);
    this.snapToGround(world, 3.2);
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
    const tangentRaw = sub(this.forward, scale(this.up, dot(this.forward, this.up)));
    const tangentF = len(tangentRaw) > 1e-4 ? normalize(tangentRaw) : copy(this.right);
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
        const vu = this.onGround ? 0 : dot(this.vel, this.up);
        this.vel = madd(nh, this.up, vu);
      } else {
        const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
        const damp = Math.exp(-dt * (this.onGround ? 22 : 12));
        const vu = this.onGround ? 0 : dot(this.vel, this.up);
        this.vel = madd(scale(horiz, damp), this.up, vu);
      }
      // Gravity along -up has a tangent component on cube faces (the sphere
      // is staircased). Applying it while standing converts into a slide off
      // every voxel. Keep people on the crust with snap; gravity only in air.
      if (this.onGround && input.jump) {
        const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
        this.vel = madd(horiz, this.up, JUMP);
        this.onGround = false;
      } else if (!this.onGround) {
        this.vel = madd(this.vel, this.up, -GRAVITY * dt);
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
    const steps = Math.max(1, Math.min(16, Math.ceil(len(this.vel) * dt / 0.08)));
    const h = dt / steps;
    const wasOnGround = this.onGround;
    const old = vec3(this.pos[0], this.pos[1], this.pos[2]);
    this.onGround = false;
    for (let s = 0; s < steps; s++) {
      madd(this.pos, this.vel, h, this.pos);
      this.collide(world);
    }
    if (!this.flying && wasOnGround) this.tryStepUp(world, old, dt);
    this.pos[0] = clamp(this.pos[0], 1.2, world.size - 2.2);
    this.pos[1] = clamp(this.pos[1], 1.2, world.size - 2.2);
    this.pos[2] = clamp(this.pos[2], 1.2, world.size - 2.2);
    const falling = dot(this.vel, this.up) <= 0.35;
    if (!this.flying && !this.onGround && falling) {
      this.snapToGround(world, wasOnGround ? 1.7 : 1.25);
    }
  }

  unstick(world: World): void {
    copy(normalize(sub(this.pos, vec3(CENTER, CENTER, CENTER))), this.up);
    for (let i = 0; i < 48; i++) {
      if (this.capsuleClear(world)) break;
      madd(this.pos, this.up, 0.12, this.pos);
    }
  }

  snapToGround(world: World, range = 1.8): void {
    copy(normalize(sub(this.pos, vec3(CENTER, CENTER, CENTER))), this.up);
    const origin = madd(this.pos, this.up, 0.9);
    const hit = world.raycast(origin, scale(this.up, -1), range);
    if (!hit) return;
    const n = vec3(hit.nx, hit.ny, hit.nz);
    if (dot(n, this.up) < 0.2) return;
    const skin = 0.04;
    if (hit.nx !== 0) this.pos[0] = hit.nx > 0 ? hit.x + 1 + skin : hit.x - skin;
    if (hit.ny !== 0) this.pos[1] = hit.ny > 0 ? hit.y + 1 + skin : hit.y - skin;
    if (hit.nz !== 0) this.pos[2] = hit.nz > 0 ? hit.z + 1 + skin : hit.z - skin;
    this.onGround = true;
    const vu = dot(this.vel, this.up);
    if (vu < 0) this.vel = sub(this.vel, scale(this.up, vu));
  }

  private tryStepUp(world: World, old: Vec3, dt: number): void {
    const horiz = sub(this.vel, scale(this.up, dot(this.vel, this.up)));
    const want = len(horiz) * dt;
    if (want < 0.008) return;
    const blocked = vec3(this.pos[0], this.pos[1], this.pos[2]);
    const got = Math.hypot(blocked[0] - old[0], blocked[1] - old[1], blocked[2] - old[2]);
    if (got > want * 0.45) return;
    const axis = Math.abs(this.up[0]) >= Math.abs(this.up[1]) && Math.abs(this.up[0]) >= Math.abs(this.up[2])
      ? 0
      : Math.abs(this.up[1]) >= Math.abs(this.up[2]) ? 1 : 2;
    const raised = vec3(old[0], old[1], old[2]);
    raised[axis] += Math.sign(this.up[axis] || 1);
    if (isSolid(world.get(Math.floor(raised[0]), Math.floor(raised[1]), Math.floor(raised[2])))) {
      copy(blocked, this.pos);
      return;
    }
    copy(raised, this.pos);
    madd(this.pos, horiz, dt, this.pos);
    this.onGround = false;
    this.collide(world);
    const stepped = Math.hypot(this.pos[0] - old[0], this.pos[1] - old[1], this.pos[2] - old[2]);
    if (stepped <= got + 0.01) copy(blocked, this.pos);
  }

  private capsuleClear(world: World): boolean {
    for (let i = 0; i < 5; i++) {
      const t = (i / 4) * HEIGHT;
      const c = madd(this.pos, this.up, t);
      if (isSolid(world.get(Math.floor(c[0]), Math.floor(c[1]), Math.floor(c[2])))) return false;
    }
    return true;
  }

  private collide(world: World): void {
    copy(normalize(sub(this.pos, vec3(CENTER, CENTER, CENTER))), this.up);
    this.pushSphere(world, this.pos, RADIUS, true);
    this.pushSphere(world, madd(this.pos, this.up, 1.12), RADIUS, false);
    this.pushSphere(world, madd(this.pos, this.up, HEIGHT), RADIUS, false);
  }

  private pushSphere(world: World, center: Vec3, radius: number, feet: boolean): void {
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
          if (d2 < 1e-10) {
            // Fully embedded: step out along planet-up, not a tiny epsilon.
            madd(this.pos, this.up, radius, this.pos);
            continue;
          }
          if (d2 >= radius * radius) continue;
          const d = Math.sqrt(d2);
          const n = vec3(dx / d, dy / d, dz / d);
          const ground = dot(n, this.up) > 0.35;
          if (feet && !ground) continue;
          const push = (radius - d) / d;
          this.pos[0] += dx * push;
          this.pos[1] += dy * push;
          this.pos[2] += dz * push;
          const vn = dot(this.vel, n);
          if (vn < 0) madd(this.vel, n, -vn, this.vel);
          if (ground) this.onGround = true;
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
