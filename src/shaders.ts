import common from "./shaders/common.wgsl?raw";
import sky from "./shaders/sky.wgsl?raw";
import terrain from "./shaders/terrain.wgsl?raw";
import water from "./shaders/water.wgsl?raw";

export const UNIFORM_FLOATS = 64; // 256 bytes

export const SKY_WGSL = common + sky;
export const TERRAIN_WGSL = common + terrain;
export const WATER_WGSL = common + water;

export type ShaderSources = {
  sky: string;
  terrain: string;
  water: string;
};

export const shaderSources = (): ShaderSources => ({
  sky: SKY_WGSL,
  terrain: TERRAIN_WGSL,
  water: WATER_WGSL,
});
