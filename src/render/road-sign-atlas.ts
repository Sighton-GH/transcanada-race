/**
 * Texture pages for road sign faces. Each page is a 2048 x 2048 canvas texture of 32 slots
 * (512 x 256 pixels); a face is drawn once into a slot at its panel's own aspect and shared by
 * every sign that looks the same. Slots are counted by use and freed when the last streamed
 * tile using them is removed; a page is added only when every slot is taken.
 *
 * Signs are retroreflective: the faces carry a small emissive share of their own colours so
 * they stay legible in low light and at night (modelled; there is no headlight-driven
 * retroreflection).
 */
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Scene} from '@babylonjs/core/scene';
import type {SignArt} from '../world/road-signs';
import {drawSignArt} from './road-sign-art';

export const SIGN_PAGE_PX = 2048, SIGN_SLOT_W = 512, SIGN_SLOT_H = 256, SIGN_SLOT_MARGIN = 8;
const SLOTS_PER_PAGE = (SIGN_PAGE_PX / SIGN_SLOT_W) * (SIGN_PAGE_PX / SIGN_SLOT_H);
/** Share of a face's own colour added as emission (sheeting seen in low light). */
export const SIGN_RETROREFLECTION = .16;

/** Where a face lies on its page, in texture coordinates (v up). */
export interface SignUvRect { u0: number; v0: number; u1: number; v1: number }
interface Page { texture: DynamicTexture; material: StandardMaterial; free: number[]; dirty: boolean }
interface Slot { page: number; slot: number; refs: number; rect: SignUvRect }

/** The face box inside a slot: centred, at the panel's aspect, inside the margin. */
export function slotBox(slot: number, widthM: number, heightM: number) {
  const cols = SIGN_PAGE_PX / SIGN_SLOT_W, sx = (slot % cols) * SIGN_SLOT_W, sy = Math.floor(slot / cols) * SIGN_SLOT_H;
  const aw = SIGN_SLOT_W - 2 * SIGN_SLOT_MARGIN, ah = SIGN_SLOT_H - 2 * SIGN_SLOT_MARGIN, ppm = Math.min(aw / widthM, ah / heightM);
  const w = widthM * ppm, h = heightM * ppm, x = sx + (SIGN_SLOT_W - w) / 2, y = sy + (SIGN_SLOT_H - h) / 2;
  return { x, y, w, h, ppm, slotX: sx, slotY: sy };
}
/** Canvas rows run down and texture v runs up (the page is uploaded with invertY). */
export function slotUvRect(slot: number, widthM: number, heightM: number): SignUvRect {
  const b = slotBox(slot, widthM, heightM);
  return { u0: b.x / SIGN_PAGE_PX, u1: (b.x + b.w) / SIGN_PAGE_PX, v0: 1 - (b.y + b.h) / SIGN_PAGE_PX, v1: 1 - b.y / SIGN_PAGE_PX };
}

export class SignAtlas {
  private readonly pages: Page[] = [];
  private readonly slots = new Map<string, Slot>();
  constructor(private readonly scene: Scene) {}
  get pageCount(): number { return this.pages.length; }
  get usedSlots(): number { return this.slots.size; }
  material(page: number): StandardMaterial { return this.pages[page]!.material; }

  private addPage(): number {
    const index = this.pages.length;
    const texture = new DynamicTexture(`road-sign-page-${index}`, {width: SIGN_PAGE_PX, height: SIGN_PAGE_PX}, this.scene, true);
    texture.hasAlpha = true; texture.anisotropicFilteringLevel = 8;
    const context = texture.getContext(); context.clearRect(0, 0, SIGN_PAGE_PX, SIGN_PAGE_PX);
    const material = new StandardMaterial(`road-sign-faces-${index}`, this.scene);
    material.diffuseTexture = texture; material.emissiveTexture = texture;
    material.emissiveColor = new Color3(SIGN_RETROREFLECTION, SIGN_RETROREFLECTION, SIGN_RETROREFLECTION);
    material.specularColor = new Color3(.06, .06, .06); material.specularPower = 32;
    material.transparencyMode = Material.MATERIAL_ALPHATEST; material.alphaCutOff = .5; material.backFaceCulling = true;
    this.pages.push({texture, material, free: Array.from({length: SLOTS_PER_PAGE}, (_, i) => SLOTS_PER_PAGE - 1 - i), dirty: false});
    return index;
  }

  /** A slot for this face (drawn now if new); call release(key) once per acquire. */
  acquire(key: string, art: SignArt, widthM: number, heightM: number): {page: number; rect: SignUvRect} {
    const existing = this.slots.get(key);
    if (existing) { existing.refs++; return {page: existing.page, rect: existing.rect}; }
    let page = this.pages.findIndex(p => p.free.length > 0);
    if (page < 0) page = this.addPage();
    const p = this.pages[page]!, slot = p.free.pop()!, box = slotBox(slot, widthM, heightM), context = p.texture.getContext();
    context.clearRect(box.slotX, box.slotY, SIGN_SLOT_W, SIGN_SLOT_H);
    drawSignArt(context as unknown as CanvasRenderingContext2D, art, box.x, box.y, box.w, box.h, box.ppm);
    p.dirty = true;
    const rect = slotUvRect(slot, widthM, heightM);
    this.slots.set(key, {page, slot, refs: 1, rect});
    return {page, rect};
  }

  release(key: string): void {
    const slot = this.slots.get(key);
    if (!slot || --slot.refs > 0) return;
    this.slots.delete(key);
    this.pages[slot.page]!.free.push(slot.slot);
  }

  /** Uploads pages drawn since the last call. */
  flush(): void { for (const page of this.pages) if (page.dirty) { page.texture.update(true); page.dirty = false; } }

  dispose(): void { for (const page of this.pages) { page.material.dispose(); page.texture.dispose(); } this.pages.length = 0; this.slots.clear(); }
}
