/** Worker entry: paints the ground map (src/world/land-painting.ts) for src/render/land-ground.ts. */
import { SquarePainter, type PaintedSquare, type SquareRequest } from '../world/land-painting';

const scope = self as unknown as { onmessage: ((event: MessageEvent<SquareRequest>) => void) | null; postMessage(message: PaintedSquare, transfer: Transferable[]): void };
const painter = new SquarePainter();
scope.onmessage = event => {
  void painter.paint(event.data).catch((error: unknown) => { console.warn('A piece of the ground map could not be painted', error); return { id: event.data.id, levels: null, retry: true }; })
    .then(made => { scope.postMessage(made, made.levels ? [...made.levels.colour, ...made.levels.detail].map(level => level.buffer) : []); });
};
