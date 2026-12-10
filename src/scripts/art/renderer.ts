// All WebGL work. Runs inside the art worker on an OffscreenCanvas, or on the main thread when
// OffscreenCanvas isn't available. It never touches the DOM: the controller sends it everything.
import { VERT, CELL_FRAG, GLYPH_FRAG } from './shaders';

export const SOURCES = ['hero', 'council', 'skills', 'jobhire', 'cadence', 'sentinel'] as const;
export const MAX = 8;

export interface Frame {
  t: number;
  live: boolean;
  n: number;
  rects: Float32Array;
  kinds: Int32Array;
  srcs: Int32Array;
  ignites: Float32Array;
  uvs: Float32Array;
  tintA: Float32Array;
  tintB: Float32Array;
  fills: Float32Array;
  veh: Float32Array;
  field: Float32Array;
  mouse: [number, number];
  scroll: number;
}

export interface Size { W: number; H: number; dpr: number; cell: [number, number] }

type GL = WebGL2RenderingContext;
type Canvas = HTMLCanvasElement | OffscreenCanvas;

// Compile without blocking: with KHR_parallel_shader_compile the driver works on another thread.
async function program(gl: GL, frag: string) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, frag);
  const p = gl.createProgram()!;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (ext) {
    while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 40));
  }
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(p) || 'link');
  }
  const loc = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (n: string) => (loc.has(n) ? loc.get(n)! : (loc.set(n, gl.getUniformLocation(p, n)), loc.get(n)!)) };
}

function texture(gl: GL, opts: { mip?: boolean; nearest?: boolean } = {}) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  const min = opts.nearest ? gl.NEAREST : opts.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, opts.nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

export async function createRenderer(canvas: Canvas, glyphs: TexImageSource, origin: string) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }) as GL | null;
  if (!gl) throw new Error('no webgl2');
  // A software rasteriser can't hold 60fps on a full-screen field; the stills look the same at rest.
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    throw new Error(`software renderer: ${name}`);
  }

  const progs = Promise.all([program(gl, CELL_FRAG), program(gl, GLYPH_FRAG)]);

  const [texts, orcaImg] = await Promise.all([
    Promise.all(SOURCES.map((s) => fetch(`${origin}/code/${s}.txt`).then((r) => r.text()))),
    fetch(`${origin}/art/orca-mask.png`).then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
  ]);
  const [cellProg, glyphProg] = await progs;

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const atlasTex = texture(gl, { mip: true });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphs);
  gl.generateMipmap(gl.TEXTURE_2D);

  const codeData = new Uint8Array(128 * 128 * SOURCES.length);
  texts.forEach((t, si) => {
    for (let i = 0; i < 128 * 128; i++) {
      const c = t.charCodeAt(i % t.length) - 32;
      codeData[si * 128 * 128 + i] = c >= 0 && c < 95 ? c : 0;
    }
  });
  const codeTex = texture(gl, { nearest: true });
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 128 * SOURCES.length, 0, gl.RED, gl.UNSIGNED_BYTE, codeData);

  // the orca mask (body, markings, height) is pre-rendered by masks.ts orcaMask()
  const orcaTex = texture(gl);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, orcaImg);

  const typeTex = texture(gl, { mip: true });
  const cellTex = texture(gl, { mip: true });
  const fbo = gl.createFramebuffer();
  let size: Size = { W: 1, H: 1, dpr: 1, cell: [8.5, 14] };
  let grid = [1, 1];

  return {
    resize(s: Size) {
      size = s;
      canvas.width = Math.round(s.W * s.dpr);
      canvas.height = Math.round(s.H * s.dpr);
      grid = [Math.ceil(s.W / s.cell[0]), Math.ceil(s.H / s.cell[1])];
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid[0], grid[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    setType(img: TexImageSource) {
      gl.bindTexture(gl.TEXTURE_2D, typeTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    render(f: Frame) {
      const { cell, dpr } = size;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, grid[0], grid[1]);
      gl.useProgram(cellProg.p);
      gl.uniform2f(cellProg.u('uGrid'), grid[0], grid[1]);
      gl.uniform2f(cellProg.u('uCellPx'), cell[0], cell[1]);
      gl.uniform2f(cellProg.u('uView'), size.W, size.H);
      gl.uniform1f(cellProg.u('uTime'), f.t);
      gl.uniform2f(cellProg.u('uMouse'), f.mouse[0], f.mouse[1]);
      gl.uniform1i(cellProg.u('uCount'), f.n);
      gl.uniform4fv(cellProg.u('uRect'), f.rects);
      gl.uniform1iv(cellProg.u('uKind'), f.kinds);
      gl.uniform1fv(cellProg.u('uIgnite'), f.ignites);
      gl.uniform4fv(cellProg.u('uTypeUV'), f.uvs);
      gl.uniform3fv(cellProg.u('uTintA'), f.tintA);
      gl.uniform3fv(cellProg.u('uTintB'), f.tintB);
      gl.uniform3fv(cellProg.u('uField'), f.field);
      gl.uniform4fv(cellProg.u('uVeh'), f.veh);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, orcaTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, typeTex);
      gl.uniform1i(cellProg.u('uOrca'), 0);
      gl.uniform1i(cellProg.u('uType'), 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(glyphProg.p);
      gl.uniform2f(glyphProg.u('uRes'), canvas.width, canvas.height);
      gl.uniform2f(glyphProg.u('uGrid'), grid[0], grid[1]);
      gl.uniform2f(glyphProg.u('uCellDev'), cell[0] * dpr, cell[1] * dpr);
      gl.uniform1f(glyphProg.u('uTime'), f.live ? f.t : 0);
      gl.uniform1f(glyphProg.u('uTimeA'), f.t);
      gl.uniform1f(glyphProg.u('uDpr'), dpr);
      gl.uniform1i(glyphProg.u('uCount'), f.n);
      gl.uniform4fv(glyphProg.u('uRect'), f.rects);
      gl.uniform1iv(glyphProg.u('uSrc'), f.srcs);
      gl.uniform1iv(glyphProg.u('uKind'), f.kinds);
      gl.uniform1fv(glyphProg.u('uIgnite'), f.ignites);
      gl.uniform4fv(glyphProg.u('uTypeUV'), f.uvs);
      gl.uniform3fv(glyphProg.u('uTintA'), f.tintA);
      gl.uniform3fv(glyphProg.u('uTintB'), f.tintB);
      gl.uniform1fv(glyphProg.u('uFill'), f.fills);
      gl.uniform1f(glyphProg.u('uScroll'), f.scroll);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, codeTex);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, typeTex);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, orcaTex);
      gl.uniform1i(glyphProg.u('uCells'), 0);
      gl.uniform1i(glyphProg.u('uAtlas'), 1);
      gl.uniform1i(glyphProg.u('uCode'), 2);
      gl.uniform1i(glyphProg.u('uType'), 3);
      gl.uniform1i(glyphProg.u('uOrca'), 4);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

export type Renderer = Awaited<ReturnType<typeof createRenderer>>;
