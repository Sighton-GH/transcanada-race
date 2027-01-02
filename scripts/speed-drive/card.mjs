/* eslint-disable */
// A stand-in graphics card: Dawn's "null" backend checks and records every WebGPU call but draws nothing, so what is
// timed is the page's own work. Needs the `webgpu` package (npm install --no-save webgpu@0.6.2).
import * as env from './env.mjs';
const { create, globals } = await import('webgpu').catch(() => { throw new Error('Install the stand-in card first: npm install --no-save webgpu@0.6.2'); });
Object.assign(globalThis, globals);
const gpu = create(['backend=null']);
Object.defineProperty(globalThis.navigator, 'gpu', { value: { requestAdapter: o => gpu.requestAdapter(o), getPreferredCanvasFormat: () => 'bgra8unorm', wgslLanguageFeatures: gpu.wgslLanguageFeatures }, configurable: true });
for (const n of ['GPUSupportedFeatures', 'WGSLLanguageFeatures']) { const p = globalThis[n]?.prototype; if (p && !p.forEach) p.forEach = function (f) { for (const x of this) f(x, x, this); }; }

const [W, H] = (process.env.SIZE ?? '2560x1440').split('x').map(Number), proto = env.win.HTMLCanvasElement.prototype;
proto.getBoundingClientRect = () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0 });
// The corner map is a small canvas: as large as the screen it would paint a hundred times the land it does.
for (const [names, size] of [[['clientWidth', 'offsetWidth'], W], [['clientHeight', 'offsetHeight'], H]]) for (const k of names) Object.defineProperty(proto, k, { get() { return this.id === 'route-map' ? 220 : size; }, configurable: true });
globalThis.innerWidth = W; globalThis.innerHeight = H;

/** A 2D canvas only records its commands in a browser, so here they cost nothing. */
const pixels = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
const paper = canvas => new Proxy({ canvas, createImageData: pixels, getImageData: (_x, _y, w, h) => pixels(w, h), measureText: t => ({ width: String(t).length * 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3, actualBoundingBoxLeft: 0, actualBoundingBoxRight: String(t).length * 10 }),
  createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({ setTransform() {} }), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) },
{ get: (o, k) => k in o ? o[k] : typeof k === 'symbol' ? undefined : (o[k] = () => undefined), set: (o, k, v) => { o[k] = v; return true; } });
proto.getContext = function (type) {
  this._c ??= {};
  if (type === '2d') return this._c.d ??= paper(this);
  if (type === 'webgl2') return this._c.gl ??= env.mockGL(this);
  if (type !== 'webgpu') return null;
  const canvas = this;
  return this._c.g ??= { canvas, configure(o) { this.o = o; this.tex = null; }, unconfigure() {}, getCurrentTexture() {
    const w = canvas.width, h = canvas.height;
    if (!this.tex || this.tex.width !== w || this.tex.height !== h) this.tex = this.o.device.createTexture({ size: [w, h], format: this.o.format, usage: (this.o.usage ?? 16) | 1 | 4 | 16, viewFormats: this.o.viewFormats ?? [] });
    return this.tex;
  } };
};

/** Width and height from a PNG or JPEG's own header; 1024 square for anything else. */
function sizeOf(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length;) { const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
  return [1024, 1024];
}
class Picture { constructor(w, h) { this.width = w; this.height = h; } close() {} }
globalThis.ImageBitmap = Picture;
globalThis.createImageBitmap = async s => { if (s instanceof Blob) return new Picture(...sizeOf(Buffer.from(await s.arrayBuffer()))); return new Picture(s.width, s.height); };
globalThis.GPUQueue.prototype.copyExternalImageToTexture = function () {};
globalThis.OffscreenCanvas = undefined;
globalThis.XMLHttpRequest = class {
  constructor() { this.l = {}; this.readyState = 0; this.status = 0; }
  addEventListener(t, f) { (this.l[t] ??= []).push(f); } removeEventListener(t, f) { this.l[t] = (this.l[t] ?? []).filter(x => x !== f); }
  open(_m, u) { this.u = u; this.readyState = 1; } setRequestHeader() {} getResponseHeader() { return null; } abort() {}
  send() { void fetch(this.u).then(async r => { const b = await r.arrayBuffer(); this.status = r.status; this.response = this.responseType === 'arraybuffer' ? b : Buffer.from(b).toString(); this.responseText = typeof this.response === 'string' ? this.response : ''; this.responseURL = this.u; this.readyState = 4; for (const t of ['readystatechange', 'load', 'loadend']) { this['on' + t]?.({}); for (const f of [...(this.l[t] ?? [])]) f({}); } }); }
};
