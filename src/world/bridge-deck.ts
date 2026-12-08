import { assertGeodetic, LocalFrame } from './geodesy';
import type { Geodetic } from './geodesy';

const MINIMUM_TANGENT_M = 1e-6;

function finitePositiveDimension(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid bridge ${name} dimension`);
}

function finiteFloat32Positions(values: number[], label: string): Float32Array {
  const positions = new Float32Array(values);
  for (let i = 0; i < positions.length; i++) {
    if (!Number.isFinite(positions[i])) throw new Error(`Nonfinite Float32 bridge ${label} position`);
  }
  return positions;
}

/** Source-backed bridge deck ribbon in a shared local frame. Parapets are inward-facing vertical strips; no girder, pier or terrain volume is implied. */
export function buildBridgeDeck(stations: readonly {position: Geodetic; distanceM:number}[], frame: LocalFrame, widthM: number, parapetHeightM: number): {deck: {positions: Float32Array; indices: Uint32Array}; parapets: {positions: Float32Array; indices: Uint32Array}} {
  if (stations.length < 2) throw new Error('Bridge deck requires at least two stations');
  finitePositiveDimension('width', widthM);
  finitePositiveDimension('parapet height', parapetHeightM);

  let previousDistance = 0;
  for (let i = 0; i < stations.length; i++) {
    const station = stations[i]!;
    assertGeodetic(station.position);
    if (!Number.isFinite(station.distanceM) || station.distanceM < 0) throw new Error('Invalid bridge station distance');
    if (i > 0 && station.distanceM <= previousDistance) throw new Error('Non-increasing bridge station distance');
    previousDistance = station.distanceM;
  }

  const halfWidth = widthM / 2;
  const deckValues: number[] = [], parapetValues: number[] = [], deckIndexValues: number[] = [], parapetIndexValues: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const station = stations[i]!;
    const stationFrame = new LocalFrame(station.position);
    let dx: number, dz: number;
    if (i === 0) {
      const next = stationFrame.toLocal(stations[1]!.position);
      dx = next.x; dz = next.z;
    } else if (i === stations.length - 1) {
      const previous = stationFrame.toLocal(stations[i - 1]!.position);
      dx = -previous.x; dz = -previous.z;
    } else {
      const previous = stationFrame.toLocal(stations[i - 1]!.position), next = stationFrame.toLocal(stations[i + 1]!.position);
      dx = next.x - previous.x; dz = next.z - previous.z;
    }
    const horizontal = Math.hypot(dx, dz);
    if (!Number.isFinite(horizontal) || horizontal <= MINIMUM_TANGENT_M) throw new Error('Coincident or near-zero bridge station tangent');

    const rightX = dz / horizontal, rightZ = -dx / horizontal;
    const leftStation = { x: -rightX * halfWidth, y: 0, z: -rightZ * halfWidth };
    const rightStation = { x: rightX * halfWidth, y: 0, z: rightZ * halfWidth };
    const transform = stationFrame.transformTo(frame);
    const left = transform.point(leftStation), right = transform.point(rightStation);
    const leftTop = transform.point({ x: leftStation.x, y: parapetHeightM, z: leftStation.z });
    const rightTop = transform.point({ x: rightStation.x, y: parapetHeightM, z: rightStation.z });

    deckValues.push(left.x, left.y, left.z, right.x, right.y, right.z);
    parapetValues.push(left.x, left.y, left.z, leftTop.x, leftTop.y, leftTop.z, right.x, right.y, right.z, rightTop.x, rightTop.y, rightTop.z);
  }

  for (let i = 1; i < stations.length; i++) {
    const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
    deckIndexValues.push(a, c, b, b, c, d);

    const p = (i - 1) * 4, q = i * 4;
    parapetIndexValues.push(
      p, p + 1, q, p + 1, q + 1, q,
      p + 2, q + 2, p + 3, q + 2, q + 3, p + 3,
    );
  }

  return {
    deck: { positions: finiteFloat32Positions(deckValues, 'deck'), indices: new Uint32Array(deckIndexValues) },
    parapets: { positions: finiteFloat32Positions(parapetValues, 'parapet'), indices: new Uint32Array(parapetIndexValues) },
  };
}
