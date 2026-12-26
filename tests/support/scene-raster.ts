/**
 * Development-only software rasteriser for Babylon scenes built on the NullEngine.
 *
 * It draws the geometry the game actually adds to the scene (streamed road,
 * shoulders, terrain, markings, signs, trees and car rigs) with flat Lambert
 * shading and distance fog, so corridor changes can be inspected as pictures on
 * machines without WebGL. It does not reproduce the game's shaders, most textures,
 * shadows or post-processing: treat its output as a geometry check, never as
 * visual-quality or GPU evidence. Foliage cards are the exception once
 * prepareCardTextures() has run: they are drawn with the painted card texture and the
 * material's alpha cut-off (flat Lambert light per card, no mipmaps).
 */
import { deflateSync } from 'node:zlib';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import { canvasRecording } from './null-scene';

export interface RasterCamera { eye: { x: number; y: number; z: number }; heading: number; pitch: number; fovDeg: number }
export interface RasterImage { width: number; height: number; rgb: Uint8Array; tags: Uint16Array; tagNames: string[] }
type RGB = readonly [number, number, number];

/** Fallback colours for textured materials, matched on material name. */
const NAMED_COLOURS: Array<[RegExp, RGB]> = [
  [/asphalt/i, [74, 76, 80]], [/gravel/i, [146, 136, 116]], [/earth|ground|terrain/i, [88, 112, 62]],
  [/water|sound/i, [30, 70, 84]], [/bark|trunk/i, [84, 62, 44]], [/leaf|needle|fol|canopy|conifer/i, [40, 78, 44]],
];

/** Mean sRGB colour of each scanned material texture, by its URL (see prepareSurfaceTextures). */
const textureMeans = new Map<string, RGB>();

/**
 * Reads the mean colour of every scanned surface texture under public/art/materials, so
 * textured materials (ground, gravel, asphalt) are drawn in their texture's average colour
 * times the material's albedo tint, as a mipmapped texture looks from a few metres away,
 * instead of a fixed colour picked by name. Materials of other textures keep the name colours.
 */
export async function prepareSurfaceTextures(folder = 'public/art/materials'): Promise<number> {
  const { default: sharp } = await import('sharp');
  const { readdirSync, existsSync } = await import('node:fs');
  if (!existsSync(folder)) return 0;
  for (const file of readdirSync(folder).filter(f => /-diffuse-[0-9a-f]+\.(jpg|png)$/.test(f))) {
    const stats = await sharp(`${folder}/${file}`).stats();
    textureMeans.set(`/art/materials/${file}`, [0, 1, 2].map(k => stats.channels[k]!.mean) as unknown as RGB);
  }
  return textureMeans.size;
}
const toLinear = (v: number) => (v / 255) ** 2.2, toSrgb = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2));

function materialColour(mesh: AbstractMesh): RGB {
  const material = mesh.material as unknown as { name?: string; albedoColor?: { r: number; g: number; b: number }; diffuseColor?: { r: number; g: number; b: number }; albedoTexture?: { url?: string | null }; diffuseTexture?: { url?: string | null } } | null;
  const name = `${material?.name ?? ''} ${mesh.name}`;
  const textured = Boolean(material?.albedoTexture ?? material?.diffuseTexture);
  const base = material?.albedoColor ?? material?.diffuseColor;
  const mean = textureMeans.get((material?.albedoTexture ?? material?.diffuseTexture)?.url ?? '');
  if (mean) { const tint = base ?? { r: 1, g: 1, b: 1 }; return [toSrgb(toLinear(mean[0]) * tint.r), toSrgb(toLinear(mean[1]) * tint.g), toSrgb(toLinear(mean[2]) * tint.b)]; }
  if (base && !textured) return [Math.round(255 * Math.min(1, base.r) ** (1 / 2.2)), Math.round(255 * Math.min(1, base.g) ** (1 / 2.2)), Math.round(255 * Math.min(1, base.b) ** (1 / 2.2))];
  for (const [pattern, colour] of NAMED_COLOURS) if (pattern.test(name)) return colour;
  return base ? [Math.round(255 * base.r), Math.round(255 * base.g), Math.round(255 * base.b)] : [160, 160, 160];
}

/** RGBA pixels of a foliage card texture, row 0 at the top of the card. */
interface CardTexture { width: number; height: number; rgba: Uint8Array; cutoff: number }
const preparedCards = new WeakMap<object, CardTexture>();

/**
 * Renders the foliage card textures the game painted (recorded by null-scene.ts's canvas
 * stand-in) to pixels, so rasterScene draws each card as the alpha-tested picture the GPU
 * would show instead of a flat triangle. Call once after the world is built; meshes whose
 * texture was not recorded keep the triangle fallback.
 */
export async function prepareCardTextures(scene: Scene): Promise<number> {
  const { default: sharp } = await import('sharp');
  let prepared = 0;
  for (const mesh of scene.meshes) {
    const material = mesh.material as unknown as { diffuseTexture?: { getContext?: () => unknown }; alphaCutOff?: number } | null;
    if (!/foliage/.test(mesh.name) || !material?.diffuseTexture?.getContext || preparedCards.has(material)) continue;
    const record = canvasRecording(material.diffuseTexture.getContext());
    if (!record || !record.width || !record.height) continue;
    const defs: string[] = [], body = record.svg(defs, { n: 0 });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${record.width}" height="${record.height}" viewBox="0 0 ${record.width} ${record.height}"><defs>${defs.join('')}</defs>${body}</svg>`;
    const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    preparedCards.set(material, { width: info.width, height: info.height, rgba: new Uint8Array(data), cutoff: Math.round(255 * (material.alphaCutOff ?? .4)) });
    prepared++;
  }
  return prepared;
}

export interface RasterOptions {
  width?: number; height?: number; maxDistanceM?: number;
  /** Meshes whose names match are skipped (sky domes, debug helpers). */
  skip?: RegExp;
  /** Name prefixes whose faces seen from below are drawn magenta and counted. */
  undersideCheck?: RegExp;
  /** Extra tag groups by mesh-name pattern, counted in the output. */
  tags?: Array<[string, RegExp]>;
  /** Instances of meshes matching `pattern` whose origin is within `radiusM` (horizontally) of the eye are not drawn, so a camera set down inside a tree still sees the scene. */
  clearAroundEye?: { radiusM: number; pattern: RegExp };
  /** Add each material's emissive colour unshaded, as the GPU does (lamps, light bars, signs). Off by default so older pictures stay comparable. */
  emissive?: boolean;
}

/** Draw every enabled, visible mesh in the scene from the camera. */
export function rasterScene(scene: Scene, camera: RasterCamera, options: RasterOptions = {}): RasterImage & { undersidePixels: number } {
  const W = options.width ?? 1280, H = options.height ?? 720, maxDistance = options.maxDistanceM ?? 2500;
  const rgb = new Uint8Array(W * H * 3), depth = new Float32Array(W * H), tags = new Uint16Array(W * H);
  const tagNames = ['sky', 'underside', ...(options.tags ?? []).map(([name]) => name)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 3, t = y / H;
    rgb[k] = 150 + 60 * t; rgb[k + 1] = 185 + 40 * t; rgb[k + 2] = 225 + 20 * t;
  }
  const sh = Math.sin(camera.heading), ch = Math.cos(camera.heading), sp = Math.sin(camera.pitch), cp = Math.cos(camera.pitch);
  const fwd = [sh * cp, sp, ch * cp], right = [ch, 0, -sh], up = [-sh * sp, cp, -ch * sp];
  const focal = (W / 2) / Math.tan(camera.fovDeg * Math.PI / 360), near = .1, E = camera.eye;
  const sun = [.35, .85, .4].map((v, _i, a) => v / Math.hypot(a[0]!, a[1]!, a[2]!));
  const world = new Vector3(), local = new Vector3();
  for (const mesh of scene.meshes) {
    if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0 || options.skip?.test(mesh.name)) continue;
    let positions = mesh.getVerticesData(VertexBuffer.PositionKind), indices = mesh.getIndices();
    if (!positions || !indices || indices.length < 3) continue;
    // A crown is one plane (four corners) or three crossing ones; both carry the card's texture coordinates.
    const card = /foliage/.test(mesh.name) ? preparedCards.get(mesh.material as object) : undefined;
    const uvs = card ? mesh.getVerticesData(VertexBuffer.UVKind) : null;
    if (/foliage/.test(mesh.name) && positions.length === 12 && !(card && uvs)) {
      // Foliage is an alpha-cut card; with no textures here, draw the conifer outline
      // (a triangle from the card's foot to its tip) instead of a solid rectangle.
      const order = [0, 1, 2, 3].sort((i, j) => positions![i * 3 + 1]! - positions![j * 3 + 1]!);
      const p = (i: number) => [positions![i * 3]!, positions![i * 3 + 1]!, positions![i * 3 + 2]!];
      const [b0, b1, t0, t1] = order.map(p) as [number[], number[], number[], number[]];
      positions = [...b0, ...b1, (t0[0]! + t1[0]!) / 2, (t0[1]! + t1[1]!) / 2, (t0[2]! + t1[2]!) / 2];
      indices = [0, 1, 2];
    }
    const meshWorld = mesh.computeWorldMatrix(true);
    const thin = (mesh as unknown as { thinInstanceCount?: number }).thinInstanceCount ? (mesh as unknown as { thinInstanceGetWorldMatrices(): Matrix[] }).thinInstanceGetWorldMatrices() : null;
    const transforms = thin?.length ? thin.map(m => m.multiply(meshWorld)) : [meshWorld];
    const colour = materialColour(mesh);
    const glow = options.emissive ? (mesh.material as unknown as { emissiveColor?: { r: number; g: number; b: number } } | null)?.emissiveColor : undefined;
    const emitted = glow ? [glow.r, glow.g, glow.b].map(v => 255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2)) : null;
    const underside = options.undersideCheck?.test(mesh.name) ?? false;
    const tagIndex = (options.tags ?? []).findIndex(([, pattern]) => pattern.test(mesh.name));
    const clear = options.clearAroundEye && options.clearAroundEye.pattern.test(mesh.name) ? options.clearAroundEye.radiusM : 0;
    for (const transform of transforms) {
      if (clear > 0 && Math.hypot(transform.m[12]! - camera.eye.x, transform.m[14]! - camera.eye.z) < clear) continue;
      const count = positions.length / 3, vx = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        local.set(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
        Vector3.TransformCoordinatesToRef(local, transform, world);
        vx[i * 3] = world.x; vx[i * 3 + 1] = world.y; vx[i * 3 + 2] = world.z;
      }
      for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
        const cx = (vx[a]! + vx[b]! + vx[c]!) / 3, cz = (vx[a + 2]! + vx[b + 2]! + vx[c + 2]!) / 3;
        const dist = Math.hypot(cx - E.x, cz - E.z);
        if (dist > maxDistance) continue;
        const e1 = [vx[b]! - vx[a]!, vx[b + 1]! - vx[a + 1]!, vx[b + 2]! - vx[a + 2]!], e2 = [vx[c]! - vx[a]!, vx[c + 1]! - vx[a + 1]!, vx[c + 2]! - vx[a + 2]!];
        let n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
        const len = Math.hypot(n[0]!, n[1]!, n[2]!);
        if (len < 1e-10) continue;
        n = n.map(v => v / len);
        const toEye = [E.x - vx[a]!, E.y - vx[a + 1]!, E.z - vx[a + 2]!];
        if (n[0]! * toEye[0]! + n[1]! * toEye[1]! + n[2]! * toEye[2]! < 0) n = n.map(v => -v);
        const fromBelow = underside && n[1]! < -.5;
        const base: RGB = fromBelow ? [255, 0, 255] : colour;
        const lambert = Math.max(0, n[0]! * sun[0]! + n[1]! * sun[1]! + n[2]! * sun[2]!);
        const fog = fromBelow ? 0 : Math.min(1, dist / (maxDistance * .9));
        const shade = [0, 1, 2].map(i => Math.round(Math.min(255, base[i]! * (fromBelow ? 1 : .42 + .58 * lambert) + (emitted && !fromBelow ? emitted[i]! : 0)) * (1 - fog) + [170, 200, 230][i]! * fog));
        const tag = fromBelow ? 1 : tagIndex >= 0 ? tagIndex + 2 : 0;
        const cam = [a, b, c].map(o => {
          const d = [vx[o]! - E.x, vx[o + 1]! - E.y, vx[o + 2]! - E.z];
          return [d[0]! * right[0]! + d[2]! * right[2]!, d[0]! * up[0]! + d[1]! * up[1]! + d[2]! * up[2]!, d[0]! * fwd[0]! + d[1]! * fwd[1]! + d[2]! * fwd[2]!] as [number, number, number];
        });
        const poly: Array<[number, number, number]> = [];
        for (let i = 0; i < 3; i++) {
          const p = cam[i]!, q = cam[(i + 1) % 3]!;
          if (p[2] >= near) poly.push(p);
          if ((p[2] >= near) !== (q[2] >= near)) { const s = (near - p[2]) / (q[2] - p[2]); poly.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, near]); }
        }
        if (poly.length < 3 || (card && poly.length !== 3) || (card && cam.some(p => p[2] < near))) continue;
        const tuv = card && uvs ? [a, b, c].map(o => [uvs[(o / 3) * 2]!, uvs[(o / 3) * 2 + 1]!] as const) : null;
        const scr = poly.map(p => [W / 2 + focal * p[0] / p[2], H / 2 - focal * p[1] / p[2], 1 / p[2]] as const);
        for (let k = 1; k + 1 < scr.length; k++) {
          const A = scr[0]!, B = scr[k]!, C = scr[k + 1]!;
          const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
          if (Math.abs(area) < 1e-9) continue;
          const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
          const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const px = x + .5, py = y + .5;
            const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
            const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const iz = w0 * A[2] + w1 * B[2] + w2 * C[2];
            const pixel = y * W + x;
            if (iz <= depth[pixel]! * 1.00002) continue;
            if (card && tuv) {
              // Perspective-correct texture lookup with the game's alpha test.
              const u = (w0 * A[2] * tuv[0]![0] + w1 * B[2] * tuv[1]![0] + w2 * C[2] * tuv[2]![0]) / iz;
              const v = (w0 * A[2] * tuv[0]![1] + w1 * B[2] * tuv[1]![1] + w2 * C[2] * tuv[2]![1]) / iz;
              const tx = Math.min(card.width - 1, Math.max(0, Math.floor(u * card.width))), ty = Math.min(card.height - 1, Math.max(0, Math.floor((1 - v) * card.height)));
              const ti = (ty * card.width + tx) * 4;
              if (card.rgba[ti + 3]! < card.cutoff) continue;
              const light = .42 + .58 * lambert;
              depth[pixel] = iz; tags[pixel] = tag;
              for (let ch = 0; ch < 3; ch++) rgb[pixel * 3 + ch] = Math.round(card.rgba[ti + ch]! * light * (1 - fog) + [170, 200, 230][ch]! * fog);
              continue;
            }
            depth[pixel] = iz; tags[pixel] = tag;
            rgb[pixel * 3] = shade[0]!; rgb[pixel * 3 + 1] = shade[1]!; rgb[pixel * 3 + 2] = shade[2]!;
          }
        }
      }
    }
  }
  let undersidePixels = 0;
  for (let i = 0; i < tags.length; i++) if (tags[i] === 1) undersidePixels++;
  return { width: W, height: H, rgb, tags, tagNames, undersidePixels };
}

/** Pixel counts per tag name. */
export function tagCounts(image: RasterImage): Record<string, number> {
  const counts: Record<string, number> = {};
  for (let i = 0; i < image.tags.length; i++) { const name = image.tagNames[image.tags[i]!]!; counts[name] = (counts[name] ?? 0) + 1; }
  return counts;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes: Uint8Array): number { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Encode an RGB image as PNG without third-party dependencies. */
export function encodePng(image: Pick<RasterImage, 'width' | 'height' | 'rgb'>): Buffer {
  const { width, height, rgb } = image, raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1); }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length), body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Chase camera behind a car pose, as the game's chase view frames it. */
export function chaseCamera(position: { x: number; y: number; z: number }, heading: number, backM = 8.5, upM = 3, pitch = -.12): RasterCamera {
  return { eye: { x: position.x - Math.sin(heading) * backM, y: position.y + upM, z: position.z - Math.cos(heading) * backM }, heading, pitch, fovDeg: 62 };
}

export { Matrix };
