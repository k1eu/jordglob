import { Game } from "./game";

const canvas = document.getElementById("view") as HTMLCanvasElement | null;
if (!canvas) throw new Error("canvas missing");

const game = new Game(canvas);
void game.start();

(window as unknown as { __capture?: () => string }).__capture = () => canvas.toDataURL("image/png");
