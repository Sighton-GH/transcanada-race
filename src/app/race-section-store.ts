/**
 * The race's sections, loaded as the drive comes near them and let go behind it. The page has one store and the
 * tile worker another (tile-workshop-host.ts): whichever prepares a tile loads what the tile is made from.
 *
 * A section is its route package, elevation grid, tile list, planting and water files and mapped land use, 2 to
 * 11 MB in all. Every file but the last is named by checksum in the race index, so a page that is still open while
 * a new version of the game goes online cannot mix the two: it says that it has to be reloaded.
 */
import type { OpenRoad } from '../race/open-race-road';
import type { RaceFile } from '../race/race-index';
import { RACE_SECTIONS, legWorldFetch } from '../race/legs';
import { parseNationalManifest, type NationalManifest, type NationalTileDescriptor } from '../world/national-data';
import { isPassingFailure } from '../world/national-streaming';
import type { OsmRoadside } from '../world/osm-roadside';
import { corridorRoute, fetchVerifiedJson, type RoutePackage } from '../world/route';
import { indexAt, type JoinBend } from '../world/route-sections';
import { registerSection, type SectionCompanions } from '../world/section-registry';
import { readSectionWater } from '../world/section-water';
import { taperJoinWidth } from '../world/section-join-bend';
import { TerrainGrid, type TerrainPackage } from '../world/terrain';
import { neighboursOf, type PilotSection, type SectionSource, type SectionTile } from './race-section-tiles';
import { GAME_UPDATED, SectionUnavailableError } from './section-error';
import { roadsideFor, validatePilotManifest } from './world-streaming-pilot';

/** Loaded this far around the car: behind it, and ahead of it at least this far or for this long at its speed. */
const LOAD_BEHIND_M = 3000, LOAD_AHEAD_M = 20_000, LOAD_AHEAD_S = 150;
/** Let go beyond this, once unused for a while. */
const KEEP_BEHIND_M = 25_000, KEEP_AHEAD_M = 40_000, KEEP_UNUSED_MS = 60_000;
/** Waits before a file that failed for a passing reason is asked for again, and how long a download may stand still. */
const RETRY_MS = [250, 1000, 3000], STALL_MS = 15_000;
/** A section something of which came this recently is on its way, or its tile is about to be made. */
const ARRIVING_MS = 10_000;

interface LoadedSection { section: PilotSection; terrain: TerrainGrid; manifest: Readonly<NationalManifest>; tiles: ReadonlyMap<string, Readonly<NationalTileDescriptor>>; roadside: OsmRoadside | null }
interface Entry { work: Promise<LoadedSection>; loaded: boolean; usedMs: number }

/** A whole file of another length than the index says is another file, however often it is asked for. */
const mayPass = (error: unknown) => isPassingFailure(error) && !(error instanceof Error && /byte count/.test(error.message));
const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

export class RaceSectionStore implements SectionSource {
  readonly manifest: Readonly<NationalManifest>;
  readonly places: SectionSource['places'];
  private readonly entries = new Map<number, Entry>();
  private readonly held = new Map<number, number>();
  private readonly loading = new Set<number>();
  private lastDataMs = -Infinity;
  /** What was fetched so far (for diagnostics and tests). */
  readonly counts = { loads: 0, files: 0, bytes: 0 };
  constructor(private readonly road: OpenRoad, private readonly fetcher: typeof fetch = (input, init) => fetch(input, init), private readonly now: () => number = () => performance.now()) {
    this.manifest = road.manifest;
    this.places = road.index.sections;
  }

  // ---- What the installer asks (SectionSource) ----
  private tileOf(tileId: string) {
    const at = this.road.tiles.get(tileId);
    if (!at) throw new Error(`Unknown race route tile ${tileId}`);
    return at;
  }
  async ready(tileId: string): Promise<void> {
    const { index, tile } = this.tileOf(tileId);
    await Promise.all(neighboursOf(tile, index, this.places).map(i => this.ensure(i)));
  }
  async section(index: number): Promise<PilotSection> { return (await this.ensure(index)).section; }
  async tile(tileId: string): Promise<SectionTile> {
    const { index } = this.tileOf(tileId), { section, manifest, tiles } = await this.ensure(index), descriptor = tiles.get(tileId);
    if (!descriptor) throw new SectionUnavailableError();
    return { index, section, descriptor, manifest };
  }
  joinBend(index: number): JoinBend | undefined { return this.road.index.sections[index]!.joinBend ?? undefined; }
  async roadside(index: number): Promise<OsmRoadside | null> { return (await this.ensure(index)).roadside; }
  hold(tileId: string): () => void {
    const { index, tile } = this.tileOf(tileId), kept = neighboursOf(tile, index, this.places);
    for (const i of kept) this.held.set(i, (this.held.get(i) ?? 0) + 1);
    let holding = true;
    return () => {
      if (!holding) return;
      holding = false;
      for (const i of kept) { const left = this.held.get(i)! - 1; if (left) this.held.set(i, left); else this.held.delete(i); }
    };
  }

  // ---- Around the car ----
  /** Starts loading what the car will reach soon and, unless `keep`, lets go of what lies far behind or ahead of it. */
  near(progressM: number, speedMps: number, keep = false): void {
    const ahead = progressM + Math.max(LOAD_AHEAD_M, LOAD_AHEAD_S * Math.abs(speedMps));
    // The one under the car first. A failure is reported by the tile that needs the section.
    for (let i = indexAt(this.places, progressM); i < this.places.length && this.places[i]!.startM <= ahead; i++) this.ensure(i).catch(() => undefined);
    for (let i = indexAt(this.places, progressM) - 1; i >= 0 && this.places[i]!.endM >= progressM - LOAD_BEHIND_M; i--) this.ensure(i).catch(() => undefined);
    if (!keep) this.trim(progressM);
  }
  trim(progressM: number): void {
    const now = this.now();
    for (const [i, entry] of this.entries) {
      const { startM, endM } = this.places[i]!;
      if (this.loading.has(i) || this.held.has(i) || now - entry.usedMs < KEEP_UNUSED_MS || (endM >= progressM - KEEP_BEHIND_M && startM <= progressM + KEEP_AHEAD_M)) continue;
      this.entries.delete(i);
      const { routeId, companions, water } = this.road.index.sections[i]!;
      // Its corridor data stays: medians, traffic and paint are asked for all along the road.
      if (companions || water) registerSection(routeId, { companions: undefined, water: undefined });
    }
  }
  /** The sections in memory. */
  get loadedIndexes(): number[] { return [...this.entries].filter(([, entry]) => entry.loaded).map(([i]) => i).sort((a, b) => a - b); }
  /** Whether something of a section arrived just now: worth waiting for what is made from it. */
  get arriving(): boolean { return this.now() - this.lastDataMs < ARRIVING_MS; }
  /** Whether a section is being loaded, even while its download stands still: it is given up or repeated in here. */
  get busy(): boolean { return this.loading.size > 0; }

  // ---- Loading ----
  /** The section, loaded once for everyone who asks. A failure that may pass is forgotten, so the next to ask tries again. */
  ensure(index: number): Promise<LoadedSection> {
    let entry = this.entries.get(index);
    if (!entry) {
      if (!this.places[index]) return Promise.reject(new Error(`The race has no section ${index}`));
      const made: Entry = entry = { loaded: false, usedMs: 0, work: this.load(index).then(section => { made.loaded = true; made.usedMs = this.now(); return section; }) };
      this.entries.set(index, made);
      this.loading.add(index); this.lastDataMs = this.now(); this.counts.loads++;
      made.work.catch((error: unknown) => { if (mayPass(error) && this.entries.get(index) === made) this.entries.delete(index); }).finally(() => { this.loading.delete(index); });
    }
    entry.usedMs = this.now();
    return entry.work;
  }
  private async load(index: number): Promise<LoadedSection> {
    try { return await this.read(index, {}); } catch (error) {
      if (mayPass(error)) throw error;
      console.warn(`The ${RACE_SECTIONS[index]!.leg.title} section did not match the race index; reading it again`, error);
    }
    // A stale copy in the browser's own cache can be replaced; anything else means another version is online.
    try { return await this.read(index, { cache: 'reload' }); } catch (error) {
      if (mayPass(error)) throw error;
      throw new SectionUnavailableError(GAME_UPDATED, { cause: error });
    }
  }
  private async read(index: number, init: RequestInit): Promise<LoadedSection> {
    const about = this.road.index.sections[index]!, { leg } = RACE_SECTIONS[index]!, folder = legWorldFetch(leg, (input, own) => this.patient(String(input), { ...own, ...init }));
    const json = <T>(file: RaceFile) => fetchVerifiedJson<T>(file, folder), optional = <T>(file: RaceFile | null) => file ? json<T>(file) : Promise.resolve(null);
    const [data, grid, listed, companions, water] = await Promise.all([json<RoutePackage>(about.route), json<TerrainPackage>(about.terrain), json<unknown>(about.tiles), optional<SectionCompanions>(about.companions), optional<unknown>(about.water)]);
    if (companions && (companions.schema !== 'tcr-section-companions/1' || companions.routeId !== about.routeId)) throw new Error('Planting file of another section');
    registerSection(about.routeId, { ...(companions ? { companions } : {}), ...(water ? { water: readSectionWater(water, about.routeId, about.route.sha256) } : {}) });
    // Each step below holds up the thread it runs in for a tenth of a second or so: let frames through between them.
    await sleep(0);
    const route = corridorRoute(data);
    if (route.id !== about.routeId || Math.abs(route.length - about.length) > .01) throw new Error(`Section ${about.routeId} loaded another route`);
    if (about.joinWidthM !== null) taperJoinWidth(route, about.startM - about.offsetM, about.joinWidthM);
    if (about.undividedFromM !== undefined) route.data.undividedFromM = about.undividedFromM;
    await sleep(0);
    const terrain = new TerrainGrid(grid);
    validatePilotManifest(listed, route, about.route.sha256, about.terrain.sha256, 'handoff');
    const manifest = parseNationalManifest(listed), roadside = await roadsideFor(route, folder);
    const { startM, endM, offsetM } = about;
    const section: PilotSection = { route, startM, endM, offsetM, routeSha256: about.route.sha256, terrainSha256: about.terrain.sha256, fetch: legWorldFetch(leg, this.fetcher), servedAt: leg.servedAt,
      grading: { waterLevelLocal: terrain.waterLevelLocal, ground: (x: number, z: number) => terrain.sampleHeight(x, z) } as PilotSection['grading'] };
    return { section, terrain, manifest, tiles: new Map(manifest.tiles.map(tile => [tile.id, tile])), roadside };
  }
  /** Downloads a whole file: repeated when the network fails it, given up when it stands still. */
  private async patient(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.download(url, init); } catch (error) {
        if (attempt >= RETRY_MS.length || !isPassingFailure(error)) throw error;
        await sleep(RETRY_MS[attempt]!);
      }
    }
  }
  private async download(url: string, init: RequestInit): Promise<Response> {
    const stop = new AbortController(), stalled = new DOMException(`Download stands still: ${url}`, 'TimeoutError');
    let timer: ReturnType<typeof setTimeout> | undefined, giveUp: (reason: DOMException) => void = () => undefined;
    const still = new Promise<never>((_, reject) => { giveUp = reject; });
    still.catch(() => undefined);
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { giveUp(stalled); stop.abort(stalled); }, STALL_MS); };
    const work = async () => {
      const response = await this.fetcher(url, { ...init, signal: stop.signal });
      if (!response.ok || !response.body) throw new Error(`World data unavailable (${response.status}): ${url}`);
      const reader = response.body.getReader(), parts: Uint8Array<ArrayBuffer>[] = [];
      for (;;) {
        const { value, done } = await reader.read();
        this.lastDataMs = this.now(); alive();
        if (done) break;
        parts.push(value); this.counts.bytes += value.byteLength;
      }
      this.counts.files++;
      return new Response(new Blob(parts));
    };
    alive();
    try { return await Promise.race([work(), still]); } finally { clearTimeout(timer); }
  }
}
