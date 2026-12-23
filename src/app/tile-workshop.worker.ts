/** Worker entry: see tile-workshop.ts (the page's side) and tile-workshop-host.ts (the work). */
import { TileWorkshopHost } from './tile-workshop-host';
import type { WorkshopReply, WorkshopRequest } from './tile-workshop';

const scope = self as unknown as { onmessage: ((event: MessageEvent<WorkshopRequest>) => void) | null; postMessage(message: WorkshopReply, transfer: Transferable[]): void };
const host = new TileWorkshopHost((reply, transfer) => { scope.postMessage(reply, transfer); });
scope.onmessage = event => { host.receive(event.data); };
