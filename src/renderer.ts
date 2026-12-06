import { lookAt, multiply, perspective, type Vec3 } from "./math";
import { VERTEX_FLOATS, type ChunkMesh } from "./mesh";
import { SKY_WGSL, TERRAIN_WGSL, UNIFORM_FLOATS, WATER_WGSL, type ShaderSources } from "./shaders";
import { CENTER, chunkKey, INNER_RADIUS, SEA_LEVEL, SIZE } from "./world";
import { buildWaterMesh } from "./water";

const SUN: Vec3 = [0.62, 0.22, 0.72];

export type DrawChunk = {
  key: number;
  vertexBuffer: GPUBuffer;
  indexBuffer: GPUBuffer;
  indexCount: number;
};

export class Renderer {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  canvas: HTMLCanvasElement;

  private uniformBuffer: GPUBuffer;
  private uniformData = new Float32Array(UNIFORM_FLOATS);
  private terrainPipeline!: GPURenderPipeline;
  private skyPipeline!: GPURenderPipeline;
  private waterPipeline!: GPURenderPipeline;
  private bindGroup!: GPUBindGroup;
  private pipelineLayout!: GPUPipelineLayout;
  private depthTex!: GPUTexture;
  private depthView!: GPUTextureView;
  private chunks = new Map<number, DrawChunk>();
  private waterVB!: GPUBuffer;
  private waterIB!: GPUBuffer;
  private waterIndexCount = 0;

  constructor(device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat, canvas: HTMLCanvasElement) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.canvas = canvas;
    this.uniformBuffer = device.createBuffer({
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  configureSurface(): void {
    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: "opaque",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  }

  async init(): Promise<void> {
    const device = this.device;
    device.addEventListener("uncapturederror", (ev) => {
      console.error("WebGPU error", ev.error);
    });

    const bgl = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } }],
    });
    this.bindGroup = device.createBindGroup({
      layout: bgl,
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
    });
    this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
    await this.createPipelines({ sky: SKY_WGSL, terrain: TERRAIN_WGSL, water: WATER_WGSL });

    const water = buildWaterMesh(96);
    this.waterVB = this.buffer(water.vertices, GPUBufferUsage.VERTEX);
    this.waterIB = this.buffer(water.indices, GPUBufferUsage.INDEX);
    this.waterIndexCount = water.indices.length;
    this.resize();
  }

  async reloadShaders(sources: ShaderSources): Promise<void> {
    await this.createPipelines(sources);
  }

  private async createPipelines(sources: ShaderSources): Promise<void> {
    const device = this.device;
    const layout = this.pipelineLayout;
    const depth = {
      format: "depth24plus" as const,
      depthWriteEnabled: true,
      depthCompare: "less" as GPUCompareFunction,
    };

    const skyMod = device.createShaderModule({ code: sources.sky, label: "sky" });
    const terrainMod = device.createShaderModule({ code: sources.terrain, label: "terrain" });
    const waterMod = device.createShaderModule({ code: sources.water, label: "water" });
    await logShader("sky", skyMod);
    await logShader("terrain", terrainMod);
    await logShader("water", waterMod);

    this.skyPipeline = await device.createRenderPipelineAsync({
      layout,
      vertex: { module: skyMod, entryPoint: "vs" },
      fragment: { module: skyMod, entryPoint: "fs", targets: [{ format: this.format }] },
      primitive: { topology: "triangle-list" },
      depthStencil: { ...depth, depthWriteEnabled: false, depthCompare: "always" },
    });
    this.terrainPipeline = await device.createRenderPipelineAsync({
      layout,
      vertex: {
        module: terrainMod,
        entryPoint: "vs",
        buffers: [
          {
            arrayStride: VERTEX_FLOATS * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x3" },
              { shaderLocation: 2, offset: 24, format: "float32x3" },
              { shaderLocation: 3, offset: 36, format: "float32" },
            ],
          },
        ],
      },
      fragment: { module: terrainMod, entryPoint: "fs", targets: [{ format: this.format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: depth,
    });
    this.waterPipeline = await device.createRenderPipelineAsync({
      layout,
      vertex: {
        module: waterMod,
        entryPoint: "vs",
        buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] }],
      },
      fragment: {
        module: waterMod,
        entryPoint: "fs",
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: { ...depth, depthWriteEnabled: false },
    });
  }

  resize(): void {
    const w = Math.max(1, this.canvas.width);
    const h = Math.max(1, this.canvas.height);
    this.depthTex?.destroy();
    this.depthTex = this.device.createTexture({
      size: { width: w, height: h },
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depthView = this.depthTex.createView();
  }

  setChunk(cx: number, cy: number, cz: number, mesh: ChunkMesh | null): void {
    const key = chunkKey(cx, cy, cz);
    const old = this.chunks.get(key);
    if (old) {
      old.vertexBuffer.destroy();
      old.indexBuffer.destroy();
      this.chunks.delete(key);
    }
    if (!mesh) return;
    this.chunks.set(key, {
      key,
      vertexBuffer: this.buffer(mesh.vertices, GPUBufferUsage.VERTEX),
      indexBuffer: this.buffer(mesh.indices, GPUBufferUsage.INDEX),
      indexCount: mesh.indexCount,
    });
  }

  private buffer(data: ArrayBufferView, usage: GPUBufferUsageFlags): GPUBuffer {
    const buf = this.device.createBuffer({
      size: Math.max(4, data.byteLength),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data as ArrayBufferView<ArrayBuffer>);
    return buf;
  }

  draw(camera: { pos: Vec3; fwd: Vec3; up: Vec3; right: Vec3; time: number }): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;
    if (this.depthTex.width !== w || this.depthTex.height !== h) this.resize();

    const aspect = w / h;
    const fovy = (72 * Math.PI) / 180;
    const fovTan = Math.tan(fovy / 2);
    const alt = Math.hypot(camera.pos[0] - CENTER, camera.pos[1] - CENTER, camera.pos[2] - CENTER);
    const proj = perspective(fovy, aspect, 0.08, Math.max(280, alt + SIZE));
    const lookTarget: Vec3 = [
      camera.pos[0] + camera.fwd[0],
      camera.pos[1] + camera.fwd[1],
      camera.pos[2] + camera.fwd[2],
    ];
    const view = lookAt(camera.pos, lookTarget, camera.up);
    const vp = multiply(proj, view);

    const u = this.uniformData;
    u.set(vp, 0);
    u[16] = camera.pos[0];
    u[17] = camera.pos[1];
    u[18] = camera.pos[2];
    u[19] = camera.time;
    const sl = Math.hypot(SUN[0], SUN[1], SUN[2]) || 1;
    u[20] = SUN[0] / sl;
    u[21] = SUN[1] / sl;
    u[22] = SUN[2] / sl;
    u[23] = SEA_LEVEL;
    u[24] = SEA_LEVEL;
    u[25] = INNER_RADIUS;
    u[26] = SEA_LEVEL * 1.28;
    u[27] = fovTan;
    u[28] = camera.right[0];
    u[29] = camera.right[1];
    u[30] = camera.right[2];
    u[31] = aspect;
    u[32] = camera.up[0];
    u[33] = camera.up[1];
    u[34] = camera.up[2];
    u[35] = 0;
    u[36] = camera.fwd[0];
    u[37] = camera.fwd[1];
    u[38] = camera.fwd[2];
    u[39] = 0;
    u[40] = CENTER;
    u[41] = CENTER;
    u[42] = CENTER;
    u[43] = 0;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);

    const encoder = this.device.createCommandEncoder();
    const colorTex = this.context.getCurrentTexture();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: colorTex.createView(),
          clearValue: { r: 0.08, g: 0.14, b: 0.28, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    pass.setBindGroup(0, this.bindGroup);
    pass.setPipeline(this.skyPipeline);
    pass.draw(3);
    pass.setPipeline(this.terrainPipeline);
    for (const c of this.chunks.values()) {
      pass.setVertexBuffer(0, c.vertexBuffer);
      pass.setIndexBuffer(c.indexBuffer, "uint32");
      pass.drawIndexed(c.indexCount);
    }
    pass.setPipeline(this.waterPipeline);
    pass.setVertexBuffer(0, this.waterVB);
    pass.setIndexBuffer(this.waterIB, "uint32");
    pass.drawIndexed(this.waterIndexCount);
    pass.end();

    this.device.queue.submit([encoder.finish()]);
  }
}

async function logShader(label: string, mod: GPUShaderModule): Promise<void> {
  const info = await mod.getCompilationInfo();
  for (const m of info.messages) {
    console.error(`[${label}] ${m.type} ${m.lineNum}:${m.linePos} ${m.message}`);
  }
}

export async function createRenderer(canvas: HTMLCanvasElement): Promise<Renderer | null> {
  try {
    if (!navigator.gpu) throw new Error("navigator.gpu is missing");
    const adapter =
      (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })) ??
      (await navigator.gpu.requestAdapter()) ??
      (await navigator.gpu.requestAdapter({ forceFallbackAdapter: true }));
    if (!adapter) throw new Error("no GPU adapter");
    const device = await adapter.requestDevice();
    void device.lost.then((info) => {
      console.error("GPU device lost", info.reason, info.message);
    });
    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("canvas.getContext('webgpu') returned null");
    const format = navigator.gpu.getPreferredCanvasFormat();
    const r = new Renderer(device, context, format, canvas);
    r.configureSurface();
    await r.init();
    return r;
  } catch (err) {
    console.error("WebGPU init failed", err);
    (globalThis as unknown as { __gpuInitError?: string }).__gpuInitError = String(err);
    return null;
  }
}
