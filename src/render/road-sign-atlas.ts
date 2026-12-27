/**
 * Texture pages for road sign faces. Each page is a 1536 x 1536 canvas texture, of 8 slots for
 * guide signs (768 x 384 pixels, 1.5 times the detail of the first pages, which drew a 4 m legend
 * about 35 pixels high and read as a blur close up) or of 36 slots for the small signs (speed
 * limits, warnings, plates, kilometre posts: 256 x 256); a face is drawn once into a slot at its panel's own
 * aspect and shared by every sign that looks the same. Slots are counted by use and freed when
 * the last streamed tile using them is removed; a page is added only when every slot of its kind is taken.
 *
 * The faces are sampled one level sharper than the GPU would pick (SignLodBias below), as games
 * do for lettering: at a distance the mipmaps otherwise average the letters into the panel.
 *
 * Signs are retroreflective: the faces carry a small emissive share of their own colours so
 * they stay legible in low light and at night (modelled; there is no headlight-driven
 * retroreflection).
 */
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {Scene} from '@babylonjs/core/scene';
import type {SignArt} from '../world/road-signs';
import {drawSignArt} from './road-sign-art';

export const SIGN_PAGE_PX = 1536;
export interface SlotFormat { readonly w: number; readonly h: number; readonly margin: number }
export const GUIDE_SLOTS: SlotFormat = Object.freeze({ w: 768, h: 384, margin: 12 }), SMALL_SLOTS: SlotFormat = Object.freeze({ w: 256, h: 256, margin: 6 });
/** Panels up to this wide and high take a small slot. */
const SMALL_SIGN_M = 1.9;
export function slotFormat(widthM: number, heightM: number): SlotFormat { return widthM <= SMALL_SIGN_M && heightM <= SMALL_SIGN_M ? SMALL_SLOTS : GUIDE_SLOTS; }
/** Mipmap level offset for the lettering: negative is sharper. */
export const SIGN_LOD_BIAS = -0.75;
const slotsPerPage = (format: SlotFormat) => (SIGN_PAGE_PX / format.w) * (SIGN_PAGE_PX / format.h);
/** Share of a face's own colour added as emission (sheeting seen in low light). */
export const SIGN_RETROREFLECTION = .16;

/** Share of the pages' size that the Minimum level draws: a face is as fine there as the first pages were, for less than half the memory. */
export const SIGN_PAGE_SHARE_MINIMUM = 2 / 3;

/** Where a face lies on its page, in texture coordinates (v up). */
export interface SignUvRect { u0: number; v0: number; u1: number; v1: number }
interface Page { format: SlotFormat; texture: DynamicTexture; material: StandardMaterial; free: number[]; dirty: boolean; waiting: Mesh[] }
interface Slot { page: number; slot: number; refs: number; rect: SignUvRect; art: SignArt; widthM: number; heightM: number }

/** The face box inside a slot: centred, at the panel's aspect, inside the margin. */
export function slotBox(slot: number, widthM: number, heightM: number, format = slotFormat(widthM, heightM)) {
  const cols = SIGN_PAGE_PX / format.w, sx = (slot % cols) * format.w, sy = Math.floor(slot / cols) * format.h;
  const aw = format.w - 2 * format.margin, ah = format.h - 2 * format.margin, ppm = Math.min(aw / widthM, ah / heightM);
  const w = widthM * ppm, h = heightM * ppm, x = sx + (format.w - w) / 2, y = sy + (format.h - h) / 2;
  return { x, y, w, h, ppm, slotX: sx, slotY: sy };
}
/** Canvas rows run down and texture v runs up (the page is uploaded with invertY). */
export function slotUvRect(slot: number, widthM: number, heightM: number): SignUvRect {
  const b = slotBox(slot, widthM, heightM);
  return { u0: b.x / SIGN_PAGE_PX, u1: (b.x + b.w) / SIGN_PAGE_PX, v0: 1 - (b.y + b.h) / SIGN_PAGE_PX, v1: 1 - b.y / SIGN_PAGE_PX };
}

/** Samples a sign face's colour SIGN_LOD_BIAS mipmap levels sharper (the alpha cut-out keeps the GPU's own level). */
export class SignLodBias extends MaterialPluginBase {
  constructor(material: StandardMaterial) { super(material, 'SignLodBias', 200, undefined, true, true); }
  override getClassName(): string { return 'SignLodBias'; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getCustomCode(shaderType: string, shaderLanguage = 0): {[pointName: string]: string} | null {
    if (shaderType !== 'fragment') return null;
    const bias = SIGN_LOD_BIAS.toFixed(2);
    return shaderLanguage === 1
      ? {CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `\n#ifdef DIFFUSE\nbaseColor=vec4f(textureSampleBias(diffuseSampler,diffuseSamplerSampler,fragmentInputs.vDiffuseUV+uvOffset,${bias}).rgb*uniforms.vDiffuseInfos.y,baseColor.a);\n#endif\n`}
      : {CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `\n#ifdef DIFFUSE\nbaseColor.rgb=texture2D(diffuseSampler,vDiffuseUV+uvOffset,${bias}).rgb*vDiffuseInfos.y;\n#endif\n`};
  }
}

export class SignAtlas {
  private readonly pages: Page[] = [];
  private readonly slots = new Map<string, Slot>();
  private share = 1;
  constructor(private readonly scene: Scene) {}
  private get px(): number { return Math.round(SIGN_PAGE_PX * this.share); }
  /** Size of the pages for a graphics level; what is on them is drawn anew. */
  setShare(share: number): void {
    if (share === this.share) return; this.share = share;
    for (const page of this.pages) { page.texture.scaleTo(this.px, this.px); page.texture.getContext().clearRect(0, 0, this.px, this.px); page.dirty = true; }
    for (const slot of this.slots.values()) this.draw(slot); this.flush();
  }
  private draw({ page, slot, art, widthM, heightM }: Slot): void {
    const p = this.pages[page]!, box = slotBox(slot, widthM, heightM), context = p.texture.getContext() as unknown as CanvasRenderingContext2D;
    context.save(); context.scale(this.share, this.share); context.clearRect(box.slotX, box.slotY, p.format.w, p.format.h);
    drawSignArt(context, art, box.x, box.y, box.w, box.h, box.ppm); context.restore(); p.dirty = true;
  }
  get pageCount(): number { return this.pages.length; }
  get usedSlots(): number { return this.slots.size; }
  material(page: number): StandardMaterial { return this.pages[page]!.material; }

  private addPage(format: SlotFormat): number {
    const index = this.pages.length;
    const texture = new DynamicTexture(`road-sign-page-${index}`, {width: this.px, height: this.px}, this.scene, true);
    texture.hasAlpha = true; texture.anisotropicFilteringLevel = 16;
    const context = texture.getContext(); context.clearRect(0, 0, this.px, this.px);
    const material = new StandardMaterial(`road-sign-faces-${index}`, this.scene);
    material.diffuseTexture = texture; material.useAlphaFromDiffuseTexture = true; material.emissiveTexture = texture;
    material.emissiveColor = new Color3(SIGN_RETROREFLECTION, SIGN_RETROREFLECTION, SIGN_RETROREFLECTION);
    material.specularColor = new Color3(.06, .06, .06); material.specularPower = 32;
    material.transparencyMode = Material.MATERIAL_ALPHATEST; material.alphaCutOff = .5; material.backFaceCulling = true;
    new SignLodBias(material);
    this.pages.push({format, texture, material, free: Array.from({length: slotsPerPage(format)}, (_, i) => slotsPerPage(format) - 1 - i), dirty: false, waiting: []});
    return index;
  }

  /** A slot for this face (drawn now if new); call release(key) once per acquire. */
  acquire(key: string, art: SignArt, widthM: number, heightM: number): {page: number; rect: SignUvRect} {
    const existing = this.slots.get(key);
    if (existing) { existing.refs++; return {page: existing.page, rect: existing.rect}; }
    const format = slotFormat(widthM, heightM);
    let page = this.pages.findIndex(p => p.format === format && p.free.length > 0);
    if (page < 0) page = this.addPage(format);
    const slot = this.pages[page]!.free.pop()!, rect = slotUvRect(slot, widthM, heightM), made: Slot = {page, slot, refs: 1, rect, art, widthM, heightM};
    this.draw(made); this.slots.set(key, made);
    return {page, rect};
  }

  release(key: string): void {
    const slot = this.slots.get(key);
    if (!slot || --slot.refs > 0) return;
    this.slots.delete(key);
    this.pages[slot.page]!.free.push(slot.slot);
  }

  /** A recycled slot may still show the previous sign until its page is uploaded. */
  showAfterUpload(index: number, meshes: Mesh[]): void {
    const page = this.pages[index]!;
    if (!page.dirty) return;
    for (const mesh of meshes) { mesh.isVisible = false; page.waiting.push(mesh); }
  }

  /** Coalesce all the new slots on each page into one mipmap upload. */
  flush(limit = Infinity): void {
    for (const page of this.pages) {
      if (!page.dirty) continue;
      if (limit-- <= 0) break;
      page.texture.update(true);
      page.dirty = false;
      for (const mesh of page.waiting) if (!mesh.isDisposed()) mesh.isVisible = true;
      page.waiting.length = 0;
    }
  }

  dispose(): void { for (const page of this.pages) { page.material.dispose(); page.texture.dispose(); } this.pages.length = 0; this.slots.clear(); }
}
