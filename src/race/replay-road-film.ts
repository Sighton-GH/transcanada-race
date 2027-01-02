import type { RoadFilm } from '../vehicles/road-film';

/** Compact optional cosmetic state; old recordings default to a clean finish. */
export type RecordedRoadFilm = [dirt: number, snow: number, bonnet: number];

export function recordRoadFilm(film?: RoadFilm): { film?: RecordedRoadFilm } {
  if (!film) return {};
  const short = (n: number) => Math.round(n * 1000) / 1000;
  const coating: RecordedRoadFilm = [short(film.dirt),short(film.snow),short(film.bonnet)];
  return coating.some(n => n !== 0) ? {film:coating} : {};
}
export function readRoadFilm(film?: RecordedRoadFilm): RoadFilm | undefined {
  return film ? {dirt:film[0],snow:film[1],bonnet:film[2]} : undefined;
}
export function validRecordedRoadFilm(film: unknown): film is RecordedRoadFilm | undefined {
  return film === undefined || Array.isArray(film) && film.length === 3 && [film[0],film[1],film[2]].every(n => Number.isFinite(n) && n >= 0 && n <= 1);
}
