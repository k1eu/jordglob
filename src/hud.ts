import { BLOCK_COLOR, BLOCK_NAMES, HOTBAR } from "./voxels";
import { altitude, type Player } from "./player";

export class Hud {
  private fpsEl: HTMLElement;
  private altEl: HTMLElement;
  private modeEl: HTMLElement;
  private hotbarEl: HTMLElement;
  private overlay: HTMLElement;
  private loadEl: HTMLElement;
  private frames = 0;
  private acc = 0;
  private fps = 0;

  constructor() {
    this.fpsEl = el("fps");
    this.altEl = el("alt");
    this.modeEl = el("mode");
    this.hotbarEl = el("hotbar");
    this.overlay = el("overlay");
    this.loadEl = el("load");
    this.buildHotbar();
  }

  private buildHotbar(): void {
    this.hotbarEl.innerHTML = "";
    HOTBAR.forEach((id, i) => {
      const slot = document.createElement("div");
      slot.className = "slot";
      slot.dataset.index = String(i);
      const swatch = document.createElement("div");
      swatch.className = "swatch";
      const c = BLOCK_COLOR[id]!;
      swatch.style.background = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = String(i + 1);
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = BLOCK_NAMES[id] ?? "";
      slot.append(swatch, key, name);
      this.hotbarEl.append(slot);
    });
  }

  setLoading(progress: number, label: string): void {
    this.loadEl.classList.remove("hidden");
    this.overlay.classList.add("hidden");
    const bar = this.loadEl.querySelector(".bar > i") as HTMLElement | null;
    const text = this.loadEl.querySelector(".load-label");
    if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
    if (text) text.textContent = label;
  }

  ready(demo: boolean): void {
    this.loadEl.classList.add("hidden");
    if (demo) this.overlay.classList.add("hidden");
    else this.overlay.classList.remove("hidden");
  }

  onPlay(fn: () => void): void {
    const go = (e: Event) => {
      e.stopPropagation();
      fn();
    };
    this.overlay.addEventListener("click", go);
    this.overlay.tabIndex = 0;
    this.overlay.addEventListener("keydown", (e) => {
      if (e.code === "Enter" || e.code === "Space") go(e);
    });
  }

  isOverlayHidden(): boolean {
    return this.overlay.classList.contains("hidden");
  }

  hideOverlay(): void {
    this.overlay.classList.add("hidden");
  }

  showOverlay(): void {
    this.overlay.classList.remove("hidden");
  }

  setDragHint(on: boolean): void {
    let hint = document.getElementById("look-hint");
    if (on) {
      if (!hint) {
        hint = document.createElement("div");
        hint.id = "look-hint";
        hint.textContent = "Click-drag to look · Esc pause";
        document.body.append(hint);
      }
      hint.classList.remove("hidden");
    } else {
      hint?.classList.add("hidden");
    }
  }

  unavailable(msg: string): void {
    this.loadEl.classList.add("hidden");
    this.overlay.classList.remove("hidden");
    this.overlay.innerHTML = `<div class="panel error"><h1>WebGPU unavailable</h1><p>${msg}</p>
      <p class="hint">Use Chrome 113+ and enable WebGPU. On Linux you may need
      <code>--enable-unsafe-webgpu --enable-features=Vulkan</code>.</p></div>`;
  }

  tick(dt: number, player: Player): void {
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.4) {
      this.fps = this.frames / this.acc;
      this.frames = 0;
      this.acc = 0;
      this.fpsEl.textContent = `${this.fps.toFixed(0)} fps`;
    }
    const a = altitude(player);
    this.altEl.textContent = a < 1 ? `${(a * 100).toFixed(0)} cm` : `${a.toFixed(1)} m`;
    this.modeEl.textContent = player.flying ? "FLY" : player.onGround ? "WALK" : "AIR";
    const slots = this.hotbarEl.children;
    for (let i = 0; i < slots.length; i++) {
      slots[i]!.classList.toggle("active", i === player.hotbar);
    }
  }
}

function el(id: string): HTMLElement {
  const n = document.getElementById(id);
  if (!n) throw new Error(`#${id} missing`);
  return n;
}
