import { generateWorld } from "./generate";
import { meshChunk } from "./mesh";
import { copy, cross, dot, len, normalize, scale, sub, vec3, type Vec3 } from "./math";
import { Player, tryDig, tryPlace } from "./player";
import { createRenderer, type Renderer } from "./renderer";
import type { ShaderSources } from "./shaders";
import { Hud } from "./hud";
import { CENTER, CHUNKS, chunkKey, worldToChunk, type World } from "./world";

const SAVE_KEY = "jordglob-save";

export class Game {
  private world!: World;
  private player = new Player();
  private renderer: Renderer | null = null;
  private hud = new Hud();
  private keys = new Set<string>();
  private canvas: HTMLCanvasElement;
  private running = false;
  private last = 0;
  private demo: boolean;
  private shot: string | null;
  private demoT = 0;
  private demoOrigin = 0;
  private seed: number;
  private dirty = new Set<number>();
  private pointerLocked = false;
  private playing = false;
  private dragLook = false;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const params = new URLSearchParams(location.search);
    this.demo = params.has("demo") || params.get("cinematic") === "1";
    this.shot = params.get("shot");
    const s = Number(params.get("seed"));
    this.seed = Number.isFinite(s) && params.has("seed") ? (s | 0) : 1337;
  }

  async start(): Promise<void> {
    this.bindInput();
    this.fit();
    window.addEventListener("resize", () => this.fit());

    this.hud.setLoading(0.02, "Requesting WebGPU adapter");
    this.renderer = await createRenderer(this.canvas);
    if (!this.renderer) {
      const extra = (globalThis as unknown as { __gpuInitError?: string }).__gpuInitError ?? "";
      this.hud.unavailable(
        `This browser did not expose <code>navigator.gpu</code>, or creating the device/pipeline failed. ${extra}`,
      );
      return;
    }

    this.hud.setLoading(0.08, "Growing a planet from seed " + this.seed);
    await yieldFrame();
    this.world = generateWorld(this.seed, (d, t, label) => {
      this.hud.setLoading(0.1 + 0.35 * (d / Math.max(t, 1)), label);
    });
    if (!this.demo) this.loadEdits();
    if (this.shot === "coast") {
      this.world.spawn = this.world.coast;
      this.world.spawnLook = this.world.coastLook;
    }
    this.player.spawnAt(this.world);

    this.hud.setLoading(0.5, "Meshing continents");
    await yieldFrame();
    let meshed = 0;
    const total = CHUNKS * CHUNKS * CHUNKS;
    for (let cz = 0; cz < CHUNKS; cz++) {
      for (let cy = 0; cy < CHUNKS; cy++) {
        for (let cx = 0; cx < CHUNKS; cx++) {
          const mesh = meshChunk(this.world, cx, cy, cz);
          this.renderer.setChunk(cx, cy, cz, mesh);
          meshed++;
        }
      }
      if (cz % 2 === 0) {
        this.hud.setLoading(0.5 + 0.45 * (meshed / total), `Meshing chunks ${meshed}/${total}`);
        await yieldFrame();
      }
    }

    this.hud.ready(this.demo || !!this.shot);
    this.running = true;
    this.last = performance.now();
    this.demoOrigin = this.last;
    this.publishDebug();
    requestAnimationFrame((t) => this.frame(t));
  }

  async reloadShaders(sources: ShaderSources): Promise<void> {
    await this.renderer?.reloadShaders(sources);
  }

  private fit(): void {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.renderer?.configureSurface();
    this.renderer?.resize();
  }

  private bindInput(): void {
    this.hud.onPlay(() => this.enterPlay());
    this.canvas.tabIndex = 0;
    window.addEventListener("keydown", (e) => {
      for (const c of keyCodes(e)) this.keys.add(c);
      if (e.code === "KeyF") this.player.flying = !this.player.flying;
      if (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3" || e.code === "Digit4" ||
          e.code === "Digit5" || e.code === "Digit6" || e.code === "Digit7" || e.code === "Digit8") {
        this.player.hotbar = Number(e.code.slice(-1)) - 1;
      }
      if (e.code === "KeyR") this.player.spawnAt(this.world);
      if (e.code === "KeyL") this.save();
      if (e.code === "Escape") {
        if (this.playing && !this.demo) this.pause();
        else document.exitPointerLock();
      }
      if (["Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => {
      for (const c of keyCodes(e)) this.keys.delete(c);
    });
    this.canvas.addEventListener("click", (e) => {
      if (this.demo) return;
      if (!this.playing) {
        this.enterPlay();
        return;
      }
      if (this.pointerLocked && e.button === 0) this.edit(true);
    });
    this.canvas.addEventListener("mousedown", (e) => {
      if (this.demo) return;
      if (!this.playing) {
        this.enterPlay();
        return;
      }
      if (e.button === 0) {
        this.dragging = true;
        if (this.pointerLocked || this.dragLook) this.edit(true);
      }
      if (e.button === 2 && this.playing) this.edit(false);
    });
    window.addEventListener("mouseup", () => { this.dragging = false; });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.dragLook = false;
        this.hud.setDragHint(false);
      } else if (this.playing && !this.demo && !this.shot) {
        this.dragLook = true;
        this.hud.setDragHint(true);
      }
    });
    window.addEventListener("mousemove", (e) => {
      if (this.demo || !this.playing) return;
      if (this.pointerLocked || (this.dragLook && this.dragging)) {
        this.player.applyLook(e.movementX, e.movementY);
      }
    });
    window.addEventListener("wheel", (e) => {
      if (!this.playing && !this.demo) return;
      this.player.hotbar = (this.player.hotbar + (e.deltaY > 0 ? 1 : 7)) % 8;
    }, { passive: true });
  }

  enterPlay(): void {
    if (this.demo || this.shot) return;
    if (!this.renderer) return;
    this.playing = true;
    this.hud.hideOverlay();
    this.canvas.focus();
    this.tryPointerLock();
  }

  private pause(): void {
    this.playing = false;
    this.dragLook = false;
    this.dragging = false;
    this.hud.setDragHint(false);
    this.hud.showOverlay();
    if (this.pointerLocked) document.exitPointerLock();
  }

  private tryPointerLock(): void {
    const req = this.canvas.requestPointerLock();
    const fail = (): void => {
      this.dragLook = true;
      this.hud.setDragHint(true);
    };
    if (req && typeof (req as Promise<void>).then === "function") {
      (req as Promise<void>).then(() => {
        this.dragLook = false;
        this.hud.setDragHint(false);
      }).catch(fail);
    } else {
      queueMicrotask(() => {
        if (document.pointerLockElement !== this.canvas) fail();
      });
    }
  }

  private edit(dig: boolean): void {
    const changed = dig ? tryDig(this.world, this.player) : tryPlace(this.world, this.player);
    if (!changed) return;
    const hit = this.world.raycast(this.player.eye(), this.player.look(), 8);
    // Remesh around last interaction: use player eye DDA again after mutation is messy.
    // Instead remesh a neighborhood of the targeted cell from a second ray...
    // We re-cast; after dig the voxel is air so we remesh from previous solid by sampling nearby.
    this.markAroundPlayer();
    this.flushDirty();
    this.save();
    void hit;
  }

  private markAroundPlayer(): void {
    const eye = this.player.eye();
    const fwd = this.player.look();
    for (let t = 0; t < 9; t += 0.5) {
      const x = Math.floor(eye[0] + fwd[0] * t);
      const y = Math.floor(eye[1] + fwd[1] * t);
      const z = Math.floor(eye[2] + fwd[2] * t);
      this.markVoxel(x, y, z);
    }
  }

  private markVoxel(x: number, y: number, z: number): void {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = worldToChunk(x + dx);
          const cy = worldToChunk(y + dy);
          const cz = worldToChunk(z + dz);
          if (cx < 0 || cy < 0 || cz < 0 || cx >= CHUNKS || cy >= CHUNKS || cz >= CHUNKS) continue;
          this.dirty.add(chunkKey(cx, cy, cz));
        }
      }
    }
  }

  private flushDirty(): void {
    if (!this.renderer) return;
    for (const key of this.dirty) {
      const cx = key % CHUNKS;
      const cy = Math.floor(key / CHUNKS) % CHUNKS;
      const cz = Math.floor(key / (CHUNKS * CHUNKS));
      this.renderer.setChunk(cx, cy, cz, meshChunk(this.world, cx, cy, cz));
    }
    this.dirty.clear();
  }

  private save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ seed: this.world.seed, edits: this.world.serializeEdits() }));
    } catch {
      /* ignore quota */
    }
  }

  private loadEdits(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as { seed?: number; edits?: { x: number; y: number; z: number; t: number }[] };
      if (data.seed !== this.world.seed || !data.edits) return;
      this.world.applyEdits(data.edits);
    } catch {
      /* ignore */
    }
  }

  private frame(now: number): void {
    if (!this.running || !this.renderer) return;
    const dt = Math.min(0.08, (now - this.last) / 1000);
    this.last = now;
    this.fit();

    if (this.shot && !this.demo) this.poseShot();
    else if (this.demo) this.driveDemo(dt);
    else if (this.playing) this.driveInput(dt);

    (globalThis as unknown as { __ready?: boolean; __demoT?: number }).__ready = true;
    (globalThis as unknown as { __demoT?: number }).__demoT = this.demoT;

    const eye = this.player.eye();
    this.renderer.draw({
      pos: eye,
      fwd: this.player.forward,
      up: this.player.up,
      right: this.player.right,
      time: now / 1000,
    });
    this.hud.tick(dt, this.player);
    this.publishDebug();
    requestAnimationFrame((t) => this.frame(t));
  }

  private publishDebug(): void {
    const planet = vec3(CENTER, CENTER, CENTER);
    const r = len(sub(this.player.pos, planet));
    (globalThis as unknown as { __jord?: unknown }).__jord = {
      ready: this.running,
      playing: this.playing,
      overlayHidden: this.hud.isOverlayHidden(),
      pos: [...this.player.pos],
      up: [...this.player.up],
      onGround: this.player.onGround,
      flying: this.player.flying,
      altitude: r - 52.15,
      keys: [...this.keys],
    };
  }

  private driveInput(dt: number): void {
    const z = (this.keys.has("KeyW") ? 1 : 0) + (this.keys.has("KeyS") ? -1 : 0);
    const x = (this.keys.has("KeyD") ? 1 : 0) + (this.keys.has("KeyA") ? -1 : 0);
    this.player.update(this.world, dt, {
      x,
      z,
      jump: this.keys.has("Space"),
      sprint: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"),
      crouch: this.keys.has("ControlLeft") || this.keys.has("KeyC"),
    });
  }

  private driveDemo(dt: number): void {
    this.demoT = (performance.now() - this.demoOrigin) / 1000;
    const t = this.demoT;
    const spawn = this.world.spawn;
    const center = vec3(CENTER, CENTER, CENTER);
    const up0 = normalize(sub(spawn, center));
    const east = orthonormal(up0);
    let look = copy(this.world.spawnLook);
    look = sub(look, scale(up0, dot(look, up0)));
    if (len(look) < 1e-3) look = east;
    normalize(look, look);

    const north = normalize(cross(up0, east));
    if (t < 0.05) this.player.yaw = Math.atan2(dot(look, east), dot(look, north));

    if (t < 10) {
      // Hover above the canopy so the forest and curved horizon read clearly.
      this.player.flying = true;
      this.player.yaw += dt * 0.12;
      this.player.pitch = -0.28;
      this.player.pos[0] = spawn[0] + up0[0] * 3.0;
      this.player.pos[1] = spawn[1] + up0[1] * 3.0;
      this.player.pos[2] = spawn[2] + up0[2] * 3.0;
      this.player.vel[0] = 0;
      this.player.vel[1] = 0;
      this.player.vel[2] = 0;
      this.player.update(this.world, dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
      this.player.pos[0] = spawn[0] + up0[0] * 3.0;
      this.player.pos[1] = spawn[1] + up0[1] * 3.0;
      this.player.pos[2] = spawn[2] + up0[2] * 3.0;
    } else if (t < 14) {
      this.player.flying = false;
      this.player.pitch = -0.08;
      this.player.update(this.world, dt, { x: 0, z: 0.45, jump: false, sprint: false, crouch: false });
    } else if (t < 20) {
      this.player.pitch = -0.48;
      this.player.update(this.world, dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
      if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) this.edit(true);
    } else if (t < 24) {
      this.player.hotbar = 2;
      this.player.pitch = -0.42;
      this.player.update(this.world, dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
      if (Math.floor(t * 1.5) !== Math.floor((t - dt) * 1.5)) this.edit(false);
    } else {
      this.player.flying = true;
      this.player.vel[0] = 0;
      this.player.vel[1] = 0;
      this.player.vel[2] = 0;
      const k = Math.min(1, Math.max(0, (t - 24) / 14));
      const ease = k * k * (3 - 2 * k);
      const r0 = 58;
      const r = r0 + 118 * ease;
      const spin = (t - 24) * 0.22;
      const tilt = 0.7;
      const cx = CENTER;
      const cy = CENTER;
      const cz = CENTER;
      const ex = east[0];
      const ey = east[1];
      const ez = east[2];
      const nx = up0[1] * ez - up0[2] * ey;
      const ny = up0[2] * ex - up0[0] * ez;
      const nz = up0[0] * ey - up0[1] * ex;
      this.player.pos[0] = cx + up0[0] * r * Math.cos(tilt) + ex * r * Math.sin(tilt) * Math.cos(spin) + nx * r * Math.sin(tilt) * Math.sin(spin);
      this.player.pos[1] = cy + up0[1] * r * Math.cos(tilt) + ey * r * Math.sin(tilt) * Math.cos(spin) + ny * r * Math.sin(tilt) * Math.sin(spin);
      this.player.pos[2] = cz + up0[2] * r * Math.cos(tilt) + ez * r * Math.sin(tilt) * Math.cos(spin) + nz * r * Math.sin(tilt) * Math.sin(spin);
      const px = this.player.pos[0] - cx;
      const py = this.player.pos[1] - cy;
      const pz = this.player.pos[2] - cz;
      const pl = Math.hypot(px, py, pz) || 1;
      this.player.forward[0] = -px / pl;
      this.player.forward[1] = -py / pl;
      this.player.forward[2] = -pz / pl;
      let ux = up0[0];
      let uy = up0[1];
      let uz = up0[2];
      const ud = ux * this.player.forward[0] + uy * this.player.forward[1] + uz * this.player.forward[2];
      ux -= this.player.forward[0] * ud;
      uy -= this.player.forward[1] * ud;
      uz -= this.player.forward[2] * ud;
      const ul = Math.hypot(ux, uy, uz);
      if (ul < 1e-4) {
        ux = east[0];
        uy = east[1];
        uz = east[2];
      } else {
        ux /= ul;
        uy /= ul;
        uz /= ul;
      }
      this.player.up[0] = ux;
      this.player.up[1] = uy;
      this.player.up[2] = uz;
      this.player.right[0] = this.player.forward[1] * uz - this.player.forward[2] * uy;
      this.player.right[1] = this.player.forward[2] * ux - this.player.forward[0] * uz;
      this.player.right[2] = this.player.forward[0] * uy - this.player.forward[1] * ux;
    }
  }

  private poseShot(): void {
    const spawn = this.world.spawn;
    const center = vec3(CENTER, CENTER, CENTER);
    const up0 = normalize(sub(spawn, center));
    const east = orthonormal(up0);
    if (this.shot === "forest") {
      this.player.flying = true;
      this.player.pitch = -0.28;
      this.player.pos[0] = spawn[0] + up0[0] * 3.0;
      this.player.pos[1] = spawn[1] + up0[1] * 3.0;
      this.player.pos[2] = spawn[2] + up0[2] * 3.0;
      this.player.update(this.world, 0, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
      this.player.pos[0] = spawn[0] + up0[0] * 3.0;
      this.player.pos[1] = spawn[1] + up0[1] * 3.0;
      this.player.pos[2] = spawn[2] + up0[2] * 3.0;
      return;
    }
    if (this.shot === "coast") {
      this.player.flying = true;
      let look = copy(this.world.coastLook);
      look = sub(look, scale(up0, dot(look, up0)));
      if (len(look) < 1e-3) look = east;
      normalize(look, look);
      look = normalize(vec3(
        look[0] - up0[0] * 0.22,
        look[1] - up0[1] * 0.22,
        look[2] - up0[2] * 0.22,
      ));
      this.player.pos[0] = spawn[0] + up0[0] * 3.6 - look[0] * 7.5;
      this.player.pos[1] = spawn[1] + up0[1] * 3.6 - look[1] * 7.5;
      this.player.pos[2] = spawn[2] + up0[2] * 3.6 - look[2] * 7.5;
      this.player.forward[0] = look[0];
      this.player.forward[1] = look[1];
      this.player.forward[2] = look[2];
      let ux = up0[0], uy = up0[1], uz = up0[2];
      const ud = ux * look[0] + uy * look[1] + uz * look[2];
      ux -= look[0] * ud; uy -= look[1] * ud; uz -= look[2] * ud;
      const ul = Math.hypot(ux, uy, uz) || 1;
      this.player.up[0] = ux / ul;
      this.player.up[1] = uy / ul;
      this.player.up[2] = uz / ul;
      this.player.right[0] = look[1] * this.player.up[2] - look[2] * this.player.up[1];
      this.player.right[1] = look[2] * this.player.up[0] - look[0] * this.player.up[2];
      this.player.right[2] = look[0] * this.player.up[1] - look[1] * this.player.up[0];
      return;
    }
    if (this.shot === "space") {
      const r = 168;
      const tilt = 0.62;
      const spin = 0.9;
      const nx = up0[1] * east[2] - up0[2] * east[1];
      const ny = up0[2] * east[0] - up0[0] * east[2];
      const nz = up0[0] * east[1] - up0[1] * east[0];
      this.player.flying = true;
      this.player.pos[0] = CENTER + up0[0] * r * Math.cos(tilt) + east[0] * r * Math.sin(tilt) * Math.cos(spin) + nx * r * Math.sin(tilt) * Math.sin(spin);
      this.player.pos[1] = CENTER + up0[1] * r * Math.cos(tilt) + east[1] * r * Math.sin(tilt) * Math.cos(spin) + ny * r * Math.sin(tilt) * Math.sin(spin);
      this.player.pos[2] = CENTER + up0[2] * r * Math.cos(tilt) + east[2] * r * Math.sin(tilt) * Math.cos(spin) + nz * r * Math.sin(tilt) * Math.sin(spin);
      const px = this.player.pos[0] - CENTER;
      const py = this.player.pos[1] - CENTER;
      const pz = this.player.pos[2] - CENTER;
      const pl = Math.hypot(px, py, pz) || 1;
      this.player.forward[0] = -px / pl;
      this.player.forward[1] = -py / pl;
      this.player.forward[2] = -pz / pl;
      let ux = up0[0];
      let uy = up0[1];
      let uz = up0[2];
      const ud = ux * this.player.forward[0] + uy * this.player.forward[1] + uz * this.player.forward[2];
      ux -= this.player.forward[0] * ud;
      uy -= this.player.forward[1] * ud;
      uz -= this.player.forward[2] * ud;
      const ul = Math.hypot(ux, uy, uz) || 1;
      this.player.up[0] = ux / ul;
      this.player.up[1] = uy / ul;
      this.player.up[2] = uz / ul;
      this.player.right[0] = this.player.forward[1] * this.player.up[2] - this.player.forward[2] * this.player.up[1];
      this.player.right[1] = this.player.forward[2] * this.player.up[0] - this.player.forward[0] * this.player.up[2];
      this.player.right[2] = this.player.forward[0] * this.player.up[1] - this.player.forward[1] * this.player.up[0];
    }
  }
}

function orthonormal(up: Vec3): Vec3 {
  const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(ref, up));
}

function keyCodes(e: KeyboardEvent): string[] {
  const out = [e.code];
  const k = e.key;
  if (k === "w" || k === "W") out.push("KeyW");
  if (k === "a" || k === "A") out.push("KeyA");
  if (k === "s" || k === "S") out.push("KeyS");
  if (k === "d" || k === "D") out.push("KeyD");
  if (k === "f" || k === "F") out.push("KeyF");
  if (k === "r" || k === "R") out.push("KeyR");
  if (k === "l" || k === "L") out.push("KeyL");
  if (k === "c" || k === "C") out.push("KeyC");
  if (k === " ") out.push("Space");
  return out;
}

function yieldFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
