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
  [0.22, 0.50, 0.14],
  [0.36, 0.20, 0.10],
  [0.40, 0.42, 0.46],
  [0.78, 0.66, 0.40],
  [0.34, 0.20, 0.10],
  [0.14, 0.42, 0.16],
  [0.82, 0.86, 0.90],
  [0.38, 0.36, 0.33],
  [0.55, 0.32, 0.24],
  [0.88, 0.90, 0.94],
  [0.14, 0.12, 0.12],
];

export const BLOCK_TOP: [number, number, number][] = [
  [0, 0, 0],
  [0.30, 0.64, 0.20],
  [0.36, 0.20, 0.10],
  [0.44, 0.46, 0.50],
  [0.84, 0.72, 0.44],
  [0.38, 0.22, 0.11],
  [0.18, 0.52, 0.20],
  [0.90, 0.93, 0.96],
  [0.42, 0.40, 0.37],
  [0.60, 0.36, 0.28],
  [0.92, 0.94, 0.97],
  [0.14, 0.12, 0.12],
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
