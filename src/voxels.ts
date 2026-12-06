export const enum Block {
  Air = 0,
  Grass = 1,
  Dirt = 2,
  Stone = 3,
  Sand = 4,
  Wood = 5,
  Leaves = 6,
  Snow = 7,
  Gravel = 8,
  Clay = 9,
  Cloud = 10,
  Bedrock = 11,
}

export const BLOCK_NAMES = [
  "Air",
  "Grass",
  "Dirt",
  "Stone",
  "Sand",
  "Wood",
  "Leaves",
  "Snow",
  "Gravel",
  "Clay",
  "Cloud",
  "Bedrock",
] as const;

/** Linear RGB for block sides. Top faces may override. */
export const BLOCK_COLOR: [number, number, number][] = [
  [0, 0, 0],
  [0.23, 0.48, 0.18],
  [0.36, 0.22, 0.12],
  [0.42, 0.44, 0.48],
  [0.78, 0.70, 0.48],
  [0.33, 0.20, 0.11],
  [0.14, 0.38, 0.18],
  [0.88, 0.92, 0.96],
  [0.45, 0.43, 0.40],
  [0.62, 0.38, 0.30],
  [0.93, 0.95, 0.98],
  [0.18, 0.16, 0.16],
];

export const BLOCK_TOP: [number, number, number][] = [
  [0, 0, 0],
  [0.32, 0.62, 0.22],
  [0.36, 0.22, 0.12],
  [0.46, 0.48, 0.52],
  [0.84, 0.76, 0.52],
  [0.38, 0.24, 0.13],
  [0.18, 0.46, 0.22],
  [0.94, 0.96, 0.98],
  [0.50, 0.48, 0.45],
  [0.68, 0.42, 0.34],
  [0.96, 0.97, 1.0],
  [0.18, 0.16, 0.16],
];

export const HOTBAR: Block[] = [
  Block.Grass,
  Block.Dirt,
  Block.Stone,
  Block.Sand,
  Block.Wood,
  Block.Leaves,
  Block.Snow,
  Block.Gravel,
];

export function isSolid(id: number): boolean {
  return id !== Block.Air && id !== Block.Cloud;
}

export function isOpaque(id: number): boolean {
  return id !== Block.Air && id !== Block.Cloud;
}

export function isBreakable(id: number): boolean {
  return id !== Block.Air && id !== Block.Bedrock;
}
