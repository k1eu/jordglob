import { lookAt, multiply, perspective, type Vec3 } from "./math";
import { VERTEX_FLOATS, type ChunkMesh } from "./mesh";
import { SKY_WGSL, TERRAIN_WGSL, TONEMAP_WGSL, UNIFORM_FLOATS, WATER_WGSL } from "./shaders";
import { CENTER, chunkKey, INNER_RADIUS, SEA_LEVEL, SIZE } from "./world";
import { buildWaterMesh } from "./water";

const SUN: Vec3 = [0.42, 0.38, 0.82];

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
  private tonemapPipeline!: GPURenderPipeline;
  private bindGroup!: GPUBindGroup;
  private tonemapBindGroup!: GPUBindGroup;
  private hdrView: GPUTextureView | null = null;
  private hdrResolveView!: GPUTextureView;
  private hdrTex: GPUTexture | null = null;
  private hdrResolve!: GPUTexture;
  private depthTex!: GPUTexture;
  private depthView!: GPUTextureView;
  private msaa = 4;

  private chunks = new Map<number, DrawChunk>();
  private waterVB!: GPUBuffer;
  private waterIB!: GPUBuffer;
  private waterIndexCount = 0;
  private terrainLayout!: GPUBindGroupLayout;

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

  async init(): Promise<void> {
    const device = this.device;
    device.addEventListener("uncapturederror", (ev) => {
      console.error("WebGPU error", ev.error);
    });
    this.msaa = 4;

    this.terrainLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } }],
    });
    const terrainBGL = this.terrainLayout;
    const postLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
      ],
    });

    this.bindGroup = device.createBindGroup({
      layout: terrainBGL,
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
    });

    const makePipelines = (msaa: number) => {
    this.msaa = msaa;
    this.skyPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [terrainBGL] }),
      vertex: { module: device.createShaderModule({ code: SKY_WGSL }), entryPoint: "vs" },
      fragment: {
        module: device.createShaderModule({ code: SKY_WGSL }),
        entryPoint: "fs",
        targets: [{ format: "rgba16float" }],
      },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "always",
      },
      multisample: { count: this.msaa },
    });

    this.terrainPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [terrainBGL] }),
      vertex: {
        module: device.createShaderModule({ code: TERRAIN_WGSL }),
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
      fragment: {
        module: device.createShaderModule({ code: TERRAIN_WGSL }),
        entryPoint: "fs",
        targets: [{ format: "rgba16float" }],
      },
      primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
      multisample: { count: this.msaa },
    });

    this.waterPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [terrainBGL] }),
      vertex: {
        module: device.createShaderModule({ code: WATER_WGSL }),
        entryPoint: "vs",
        buffers: [
          {
            arrayStride: 12,
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
          },
        ],
      },
      fragment: {
        module: device.createShaderModule({ code: WATER_WGSL }),
        entryPoint: "fs",
        targets: [
          {
            format: "rgba16float",
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      multisample: { count: this.msaa },
    });

    this.tonemapPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [postLayout] }),
      vertex: { module: device.createShaderModule({ code: TONEMAP_WGSL }), entryPoint: "vs" },
      fragment: {
        module: device.createShaderModule({ code: TONEMAP_WGSL }),
        entryPoint: "fs",
        targets: [{ format: this.format }],
      },
      primitive: { topology: "triangle-list" },
    });
    };

    try {
      makePipelines(4);
    } catch (err) {
      console.warn("MSAA 4x unavailable, falling back to 1x", err);
      makePipelines(1);
    }

    const water = buildWaterMesh(80);
    this.waterVB = this.buffer(water.vertices, GPUBufferUsage.VERTEX);
    this.waterIB = this.buffer(water.indices, GPUBufferUsage.INDEX);
    this.waterIndexCount = water.indices.length;

    this.resize();
  }

  resize(): void {
    const w = Math.max(1, this.canvas.width);
    const h = Math.max(1, this.canvas.height);
    this.hdrTex?.destroy();
    this.hdrResolve?.destroy();
    this.depthTex?.destroy();
    if (this.msaa > 1) {
      this.hdrTex = this.device.createTexture({
        size: { width: w, height: h },
        format: "rgba16float",
        sampleCount: this.msaa,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.hdrView = this.hdrTex.createView();
    } else {
      this.hdrTex = null;
      this.hdrView = null;
    }
    this.hdrResolve = this.device.createTexture({
      size: { width: w, height: h },
      format: "rgba16float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.depthTex = this.device.createTexture({
      size: { width: w, height: h },
      format: "depth24plus",
      sampleCount: this.msaa,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.hdrResolveView = this.hdrResolve.createView();
    this.depthView = this.depthTex.createView();
    this.tonemapBindGroup = this.device.createBindGroup({
      layout: this.tonemapPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.hdrResolveView },
      ],
    });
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

  draw(camera: {
    pos: Vec3;
    fwd: Vec3;
    up: Vec3;
    right: Vec3;
    time: number;
  }): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;
    if (this.hdrResolve.width !== w || this.hdrResolve.height !== h) this.resize();

    const aspect = w / h;
    const fovy = (62 * Math.PI) / 180;
    const fovTan = Math.tan(fovy / 2);
    const alt = Math.hypot(camera.pos[0] - CENTER, camera.pos[1] - CENTER, camera.pos[2] - CENTER);
    const near = 0.08;
    const far = Math.max(280, alt + SIZE);
    const proj = perspective(fovy, aspect, near, far);
    const target: Vec3 = [
      camera.pos[0] + camera.fwd[0],
      camera.pos[1] + camera.fwd[1],
      camera.pos[2] + camera.fwd[2],
    ];
    const view = lookAt(camera.pos, target, camera.up);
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
    const colorAttachment: GPURenderPassColorAttachment =
      this.msaa > 1
        ? {
            view: this.hdrView!,
            resolveTarget: this.hdrResolveView,
            clearValue: { r: 0.01, g: 0.015, b: 0.03, a: 1 },
            loadOp: "clear",
            storeOp: "discard",
          }
        : {
            view: this.hdrResolveView,
            clearValue: { r: 0.01, g: 0.015, b: 0.03, a: 1 },
            loadOp: "clear",
            storeOp: "store",
          };
    const hdrPass = encoder.beginRenderPass({
      colorAttachments: [colorAttachment],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    hdrPass.setBindGroup(0, this.bindGroup);
    hdrPass.setPipeline(this.skyPipeline);
    hdrPass.draw(3);

    hdrPass.setPipeline(this.terrainPipeline);
    for (const c of this.chunks.values()) {
      hdrPass.setVertexBuffer(0, c.vertexBuffer);
      hdrPass.setIndexBuffer(c.indexBuffer, "uint32");
      hdrPass.drawIndexed(c.indexCount);
    }

    hdrPass.setPipeline(this.waterPipeline);
    hdrPass.setVertexBuffer(0, this.waterVB);
    hdrPass.setIndexBuffer(this.waterIB, "uint32");
    hdrPass.drawIndexed(this.waterIndexCount);
    hdrPass.end();

    const screen = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    screen.setPipeline(this.tonemapPipeline);
    screen.setBindGroup(0, this.tonemapBindGroup);
    screen.draw(3);
    screen.end();
    this.device.queue.submit([encoder.finish()]);
  }
}

export async function createRenderer(canvas: HTMLCanvasElement): Promise<Renderer | null> {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });
  const r = new Renderer(device, context, format, canvas);
  await r.init();
  return r;
}
