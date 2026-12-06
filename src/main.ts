import { Game } from "./game";
import { shaderSources } from "./shaders";

const canvas = document.getElementById("view") as HTMLCanvasElement | null;
if (!canvas) throw new Error("canvas missing");

const game = new Game(canvas);
void game.start();

(window as unknown as { __capture?: () => string }).__capture = () => canvas.toDataURL("image/png");

if (import.meta.hot) {
  import.meta.hot.accept("./shaders", (mod) => {
    if (!mod) return;
    const sources = typeof mod.shaderSources === "function" ? mod.shaderSources() : shaderSources();
    void game.reloadShaders(sources);
  });
}
