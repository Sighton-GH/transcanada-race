/** Worker entry: paints the land from above for the maps (src/ui/satellite-map.ts), so that no drawing waits for it. */
import { SatellitePainter } from '../ui/satellite-paint';
import { TILE_PX } from '../ui/satellite-grid';
import { LEVEL_0_PICTURES, OVERVIEW_PICTURE } from '../ui/generated/satellite-map';
import type { SatelliteAnswer, SatelliteRequest } from '../ui/satellite-map';

const scope = self as unknown as { onmessage: ((event: MessageEvent<SatelliteRequest>) => void) | null; postMessage(message: SatelliteAnswer, transfer: Transferable[]): void };
const painter = new SatellitePainter();
async function read(url: string, options?: ImageBitmapOptions): Promise<ImageBitmap> { const answer = await fetch(url, { redirect: 'error', mode: 'same-origin' }); if (!answer.ok) throw new Error(`Map picture unavailable (${answer.status})`); return createImageBitmap(await answer.blob(), options); }
async function picture({ tile, width }: SatelliteRequest): Promise<ImageBitmap> {
  if (!tile) return read(OVERVIEW_PICTURE.url, width < OVERVIEW_PICTURE.width ? { resizeWidth: width, resizeHeight: Math.round(width * OVERVIEW_PICTURE.height / OVERVIEW_PICTURE.width), resizeQuality: 'high' } : undefined);
  const ready = tile.level ? undefined : LEVEL_0_PICTURES[`${tile.column}/${tile.row}`];
  return ready ? read(ready) : createImageBitmap(new ImageData(await painter.paint(tile), TILE_PX, TILE_PX));
}
scope.onmessage = ({ data }) => {
  void picture(data).catch((error: unknown) => { console.warn('A piece of the map could not be painted', error); return null; }).then(made => scope.postMessage({ id: data.id, picture: made }, made ? [made] : []));
};
