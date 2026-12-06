import { generateWorld } from "./generate";
import { meshChunk } from "./mesh";
import { add, copy, cross, normalize, scale, sub, vec3, type Vec3 } from "./math";
import { Player, tryDig, tryPlace } from "./player";
import { createRenderer, type Renderer } from "./renderer";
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
  private demoT = 0;
  private seed: number;
  private dirty = new Set<number>();
  private pointerLocked = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const params = new URLSearchParams(location.search);
    this.demo = params.has("demo") || params.get("cinematic") === "1";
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
      this.hud.unavailable(
        "This browser did not expose <code>navigator.gpu</code>, or no adapter could be created.",
      );
      return;
    }

    this.hud.setLoading(0.08, "Growing a planet from seed " + this.seed);
    await yieldFrame();
    this.world = generateWorld(this.seed, (d, t, label) => {
      this.hud.setLoading(0.1 + 0.35 * (d / Math.max(t, 1)), label);
    });
    this.loadEdits();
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

    this.hud.ready(this.demo);
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  private fit(): void {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.floor(this.canvas.clientHeight * dpr);
  }

  private bindInput(): void {
    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (e.code === "KeyF") this.player.flying = !this.player.flying;
      if (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3" || e.code === "Digit4" ||
          e.code === "Digit5" || e.code === "Digit6" || e.code === "Digit7" || e.code === "Digit8") {
        this.player.hotbar = Number(e.code.slice(-1)) - 1;
      }
      if (e.code === "KeyR") this.player.spawnAt(this.world);
      if (e.code === "KeyL") this.save();
      if (e.code === "Escape") document.exitPointerLock();
      if (["Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    this.canvas.addEventListener("click", (e) => {
      if (this.demo) return;
      if (!this.pointerLocked) {
        this.canvas.requestPointerLock();
        this.hud.hideOverlay();
        return;
      }
      if (e.button === 0) this.edit(true);
    });
    this.canvas.addEventListener("mousedown", (e) => {
      if (!this.pointerLocked || this.demo) return;
      if (e.button === 0) this.edit(true);
      if (e.button === 2) this.edit(false);
    });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked && !this.demo) this.hud.showOverlay();
    });
    window.addEventListener("mousemove", (e) => {
      if (!this.pointerLocked || this.demo) return;
      this.player.applyLook(e.movementX, e.movementY);
    });
    window.addEventListener("wheel", (e) => {
      if (!this.pointerLocked && !this.demo) return;
      this.player.hotbar = (this.player.hotbar + (e.deltaY > 0 ? 1 : 7)) % 8;
    }, { passive: true });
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
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.fit();

    if (this.demo) this.driveDemo(dt);
    else this.driveInput(dt);

    const eye = this.player.eye();
    this.renderer.draw({
      pos: eye,
      fwd: this.player.forward,
      up: this.player.up,
      right: this.player.right,
      time: now / 1000,
    });
    this.hud.tick(dt, this.player);
    requestAnimationFrame((t) => this.frame(t));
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
    this.demoT += dt;
    const t = this.demoT;
    const spawn = this.world.spawn;
    const up0 = normalize(sub(spawn, vec3(CENTER, CENTER, CENTER)));
    const east = orthonormal(up0);

    if (t < 3.2) {
      this.player.pos = copy(spawn);
      this.player.yaw = 0.15 + t * 0.18;
      this.player.pitch = -0.12;
      this.player.flying = false;
      this.player.update(this.world, dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
    } else if (t < 11) {
      this.player.flying = false;
      this.player.yaw = 0.4;
      this.player.pitch = -0.05;
      this.player.update(this.world, dt, { x: 0, z: 1, jump: false, sprint: false, crouch: false });
    } else if (t < 16) {
      this.player.pitch = 0.55;
      this.player.update(this.world, dt, { x: 0, z: 0.15, jump: false, sprint: false, crouch: false });
      if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) this.edit(true);
    } else if (t < 20) {
      this.player.hotbar = 2;
      this.player.pitch = 0.45;
      this.player.update(this.world, dt, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
      if (Math.floor(t * 1.6) !== Math.floor((t - dt) * 1.6)) this.edit(false);
    } else if (t < 34) {
      this.player.flying = true;
      this.player.pitch = 0.55;
      this.player.update(this.world, dt, { x: 0, z: -0.2, jump: true, sprint: t > 24, crouch: false });
    } else {
      this.player.flying = true;
      const r = 52 + 78;
      const a = (t - 34) * 0.18;
      const p = add(vec3(CENTER, CENTER, CENTER), add(scale(up0, r * 0.15), add(scale(east, Math.cos(a) * r), scale(cross(up0, east), Math.sin(a) * r))));
      this.player.pos = p;
      const to = normalize(sub(vec3(CENTER, CENTER, CENTER), p));
      this.player.up = normalize(sub(p, vec3(CENTER, CENTER, CENTER)));
      this.player.forward = to;
      this.player.right = normalize(cross(this.player.forward, this.player.up));
      this.player.vel = vec3();
    }
  }
}

function orthonormal(up: Vec3): Vec3 {
  const ref: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(ref, up));
}

function yieldFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
