/**
 * Headless spawn + walking check (no WebGPU).
 * Asserts seed 1337 puts you on grass, idle doesn't fall through the crust,
 * holding W for 2s moves along the surface at roughly constant altitude,
 * and jump briefly leaves the ground.
 */
import { generateWorld } from "../src/generate.ts";
import { Block, BLOCK_NAMES } from "../src/voxels.ts";
import { CENTER, SEA_LEVEL } from "../src/world.ts";
import { Player, tryDig, tryPlace } from "../src/player.ts";

function fail(msg: string): never {
  console.error("FAIL", msg);
  process.exit(1);
}

function radius(p: { 0: number; 1: number; 2: number }): number {
  return Math.hypot(p[0] - CENTER, p[1] - CENTER, p[2] - CENTER);
}

const world = generateWorld(1337);
const player = new Player();
player.spawnAt(world);

const spawn = [...player.pos] as [number, number, number];
const r0 = radius(player.pos);
const up = [...player.up];
const below = [
  Math.floor(spawn[0] - up[0] * 0.7),
  Math.floor(spawn[1] - up[1] * 0.7),
  Math.floor(spawn[2] - up[2] * 0.7),
] as const;
const under = world.get(below[0], below[1], below[2]);
console.log("spawn", spawn, "r", r0.toFixed(3), "alt", (r0 - SEA_LEVEL).toFixed(3));
console.log("onGround", player.onGround, "flying", player.flying);
console.log("block under feet", BLOCK_NAMES[under] ?? under, below);
console.log("look", [...player.forward]);

if (!player.onGround) fail("spawn is not onGround");
if (under !== Block.Grass && under !== Block.Dirt && under !== Block.Sand) {
  fail(`expected grass/dirt/sand under feet, got ${BLOCK_NAMES[under] ?? under}`);
}
if (r0 < SEA_LEVEL + 1.5 || r0 > 64) fail(`spawn radius ${r0} is not on the crust`);

for (let i = 0; i < 60; i++) {
  player.update(world, 1 / 60, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
}
const rIdle = radius(player.pos);
const idleFall = Math.abs(rIdle - r0);
console.log("after 1s idle", { pos: [...player.pos], onGround: player.onGround, alt: rIdle - SEA_LEVEL, fall: idleFall });
if (idleFall > 0.6) fail(`fell through crust while idle (Δr=${idleFall})`);
if (!player.onGround) fail("idle left onGround=false");

const start = [...player.pos];
const startR = radius(player.pos);
for (let i = 0; i < 120; i++) {
  player.update(world, 1 / 60, { x: 0, z: 1, jump: false, sprint: false, crouch: false });
}
const end = player.pos;
const endR = radius(end);
const dist = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
const altDrift = Math.abs(endR - startR);
console.log("after 2s W", { pos: [...end], onGround: player.onGround, dist, altDrift, alt: endR - SEA_LEVEL });
if (dist < 4) fail(`did not walk along the surface (dist=${dist})`);
if (altDrift > 2.5) fail(`altitude drifted too much while walking (Δr=${altDrift})`);
if (!player.onGround) fail("walking left onGround=false");

const beforeJump = radius(player.pos);
player.update(world, 1 / 60, { x: 0, z: 0, jump: true, sprint: false, crouch: false });
let maxR = radius(player.pos);
let leftGround = !player.onGround;
for (let i = 0; i < 45; i++) {
  player.update(world, 1 / 60, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
  maxR = Math.max(maxR, radius(player.pos));
  if (!player.onGround) leftGround = true;
}
const afterJump = radius(player.pos);
console.log("jump", { leftGround, peak: maxR - beforeJump, landed: player.onGround, back: Math.abs(afterJump - beforeJump) });
if (!leftGround) fail("jump did not leave the ground");
if (maxR - beforeJump < 0.4) fail("jump height too small");
if (!player.onGround) fail("did not land after jump");

let dug = false;
let placed = false;
for (const pitch of [-0.4, -0.65, -0.25, 0.2]) {
  player.pitch = pitch;
  player.update(world, 0, { x: 0, z: 0, jump: false, sprint: false, crouch: false });
  if (!dug) dug = tryDig(world, player);
  if (!placed) placed = tryPlace(world, player);
}
console.log("dig", dug, "place", placed);
if (!dug) fail("dig did not change a block");
if (!placed) fail("place did not change a block");

console.log("OK walk-sim");
