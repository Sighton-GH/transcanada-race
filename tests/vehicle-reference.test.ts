import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../src/vehicles/definitions';
import { calibrateVehicle, ONE_FOOT_METRES } from '../src/vehicles/calibration';
import { buildParameterProvenance, mechanicalParameters } from '../src/vehicles/provenance';
import type { ParameterDossier, VehicleParameterProvenance } from '../src/vehicles/provenance';

interface Source {
  id: string; url: string; author: string; kind: string; access: string; note: string;
}
interface Target { value: number; sourceIds: string[]; kind: string }
interface Dossier extends ParameterDossier {
  trim: string;
  legality: { basis: string; jurisdiction: string; sourceIds: string[]; scope: string };
  production: { status: string; sourceIds: string[] };
  performance: {
    acceleration100: Target | null;
    acceleration200: Target | null;
    customerLimiterKmh: Target | null;
    measuredTopSpeedKmh: Target | null;
    protocol: { timing: string; rolloutM: number | null; eligibleForMatchedAccelerationGate: boolean };
  };
  excludedConfigurations: string[];
  conflicts: string[];
  calibrationGaps: string[];
}
interface Register {
  schemaVersion: number;
  state: string;
  rules: { accelerationToleranceFraction: number; topSpeedToleranceFraction: number };
  sources: Source[];
  vehicles: Dossier[];
}
interface Matrix {
  schemaVersion: number;
  mechanicalSha256: string;
  dossierSha256: string;
  vehicles: VehicleParameterProvenance[];
}
const directory = 'assets/vehicle-reference-data/';
const dossierBytes = readFileSync(directory + 'reference-dossiers.json');
const register: Register = JSON.parse(dossierBytes.toString('utf8'));
const sourceMap = new Map(register.sources.map(source => [source.id, source]));
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const mechanicalSha256 = hash(JSON.stringify(VEHICLES.map(definition => ({ id: definition.id, values: mechanicalParameters(definition) }))));
const currentMatrix: Matrix = {
  schemaVersion: 1,
  mechanicalSha256,
  dossierSha256: hash(dossierBytes),
  vehicles: buildParameterProvenance(VEHICLES, register.vehicles),
};
if (process.env.UPDATE_VEHICLE_PROVENANCE === '1') {
  writeFileSync(directory + 'simulation-parameters.json', JSON.stringify(currentMatrix, null, 2) + '\n');
}

// Independent minimal Office ZIP extraction: central-directory sizes handle data descriptors.
function readOfficeEntries(bytes: Buffer): Map<string, string> {
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50) throw new Error('Missing ZIP directory');
  const count = bytes.readUInt16LE(end + 10);
  let directoryOffset = bytes.readUInt32LE(end + 16);
  const entries = new Map<string, string>();
  for (let index = 0; index < count; index++) {
    if (bytes.readUInt32LE(directoryOffset) !== 0x02014b50) throw new Error('Invalid ZIP directory entry');
    const method = bytes.readUInt16LE(directoryOffset + 10);
    const compressedSize = bytes.readUInt32LE(directoryOffset + 20);
    const nameLength = bytes.readUInt16LE(directoryOffset + 28);
    const extraLength = bytes.readUInt16LE(directoryOffset + 30);
    const commentLength = bytes.readUInt16LE(directoryOffset + 32);
    const localOffset = bytes.readUInt32LE(directoryOffset + 42);
    const name = bytes.subarray(directoryOffset + 46, directoryOffset + 46 + nameLength).toString('utf8');
    const dataOffset = localOffset + 30 + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28);
    const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
    if (name.endsWith('.xml')) {
      if (method !== 0 && method !== 8) throw new Error('Unsupported Office ZIP compression');
      entries.set(name, (method === 8 ? inflateRawSync(compressed) : compressed).toString('utf8'));
    }
    directoryOffset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
function xmlText(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

describe('vehicle primary-reference integrity', () => {
  it('binds all ten immediately available archetypes to inspected primary production and road-use evidence', () => {
    expect(register.schemaVersion).toBe(1);
    expect(register.state).toContain('release gates remain open');
    expect(VEHICLES).toHaveLength(10);
    expect(new Set(VEHICLES.map(definition => definition.id)).size).toBe(10);
    expect(register.vehicles.map(dossier => dossier.id).sort()).toEqual(VEHICLES.map(definition => definition.id).sort());
    expect(sourceMap.size).toBe(register.sources.length);
    const allowedKinds = ['manufacturer', 'manufacturer-issued-wire', 'manufacturer-document-reprint', 'government'];
    for (const source of register.sources) {
      expect(allowedKinds).toContain(source.kind);
      expect(source.url).toMatch(/^https:\/\//);
      expect(source.author.length).toBeGreaterThan(5);
      if (source.kind === 'manufacturer-document-reprint') expect(source.note.length).toBeGreaterThan(70);
    }
    for (const definition of VEHICLES) {
      const dossier = register.vehicles.find(value => value.id === definition.id)!;
      expect(definition.reference.legalityVerified).toBe(true);
      expect(definition.reference.productionStatus).toBe('customer-production');
      expect(definition.reference.dossierPath).toBe(directory + 'reference-dossiers.json#' + definition.id);
      expect(dossier.legality.jurisdiction.length).toBeGreaterThan(10);
      expect(dossier.legality.scope.length).toBeGreaterThan(20);
      expect(dossier.production.status).toBe('customer-production');
      for (const sourceId of [...dossier.legality.sourceIds, ...dossier.production.sourceIds]) {
        expect(sourceMap.has(sourceId), definition.id + '/' + sourceId).toBe(true);
        expect(definition.reference.sources, definition.id + ' omits production/road-use provenance').toContain(sourceMap.get(sourceId)!.url);
      }
      expect([...sourceMap.values()].some(source => source.url === definition.reference.accelerationProtocol?.source),
        definition.id + ' acceleration protocol must point to the actual primary source').toBe(true);
      for (const target of [dossier.performance.acceleration100, dossier.performance.acceleration200]) {
        for (const sourceId of target?.sourceIds ?? []) {
          expect(definition.reference.sources, definition.id + ' omits supporting primary source').toContain(sourceMap.get(sourceId)!.url);
        }
      }
    }
    expect(register.sources.some(source => source.url.includes('caricos.com'))).toBe(false);
  });

  it('accounts for every mechanical property and checks every sourced numeric adoption against its explicit unit conversion', () => {
    const matrix: Matrix = JSON.parse(readFileSync(directory + 'simulation-parameters.json', 'utf8'));
    expect(matrix).toEqual(currentMatrix);
    let published = 0;
    let estimates = 0;
    for (const vehicle of matrix.vehicles) {
      const definition = VEHICLES.find(value => value.id === vehicle.vehicleId)!;
      expect(vehicle.parameters.map(parameter => parameter.parameter)).toEqual(mechanicalParameters(definition).map(([key]) => key));
      for (const parameter of vehicle.parameters) {
        if (parameter.classification === 'reference-claim') {
          published++;
          expect(definition.sourcedParameters).toContain(parameter.parameter);
          expect(sourceMap.has(parameter.sourceId!)).toBe(true);
          const converted = parameter.referenceValue! * parameter.conversionFactor!;
          // Only unit/printed-number rounding is allowed; this is NOT a performance acceptance tolerance.
          expect(Math.abs(Number(parameter.value) - converted) / Math.max(1, Math.abs(converted))).toBeLessThanOrEqual(0.001);
        } else {
          estimates++;
          expect(parameter.confidence).toBe('engineering-estimate');
          expect(parameter.sourceId).toBeNull();
          expect(parameter.note.length).toBeGreaterThan(15);
        }
      }
      expect(vehicle.parameters.find(parameter => parameter.parameter === 'boostedEnvelopeMps')?.classification).toBe('estimated');
    }
    expect(published).toBeGreaterThan(30);
    expect(estimates).toBeGreaterThan(published);
    const broken = structuredClone(register.vehicles);
    delete broken[0]!.parameterFacts.massKg;
    expect(() => buildParameterProvenance(VEHICLES, broken)).toThrow('Missing parameter source');
  });

  it('keeps rollout, unknown timing, fuel variants and record speeds from silently passing stock calibration', () => {
    expect(register.rules.accelerationToleranceFraction).toBe(0.1);
    expect(register.rules.topSpeedToleranceFraction).toBe(0.05);
    for (const definition of VEHICLES) {
      const dossier = register.vehicles.find(value => value.id === definition.id)!;
      const protocol = dossier.performance.protocol;
      expect(definition.reference.accelerationProtocol?.timing).toBe(protocol.timing);
      expect(definition.reference.acceleration100Seconds).toBe(dossier.performance.acceleration100?.value ?? null);
      expect(definition.reference.acceleration200Seconds).toBe(dossier.performance.acceleration200?.value ?? null);
      expect(dossier.excludedConfigurations.length).toBeGreaterThan(0);
      expect(dossier.conflicts.length).toBeGreaterThan(0);
      expect(dossier.calibrationGaps.length).toBeGreaterThan(0);
      const result = calibrateVehicle(definition, 15);
      if (protocol.timing === 'undisclosed') {
        expect(protocol.eligibleForMatchedAccelerationGate).toBe(false);
        expect(result.comparison100).toBe(definition.reference.acceleration100Seconds === null ? 'NO COMPARABLE TARGET' : 'TEST PROTOCOL UNDISCLOSED');
        expect(result.comparison200).toBe(definition.reference.acceleration200Seconds === null ? 'NO COMPARABLE TARGET' : 'TEST PROTOCOL UNDISCLOSED');
      } else {
        expect(definition.id).toBe('aurora-e');
        expect(protocol.rolloutM).toBe(ONE_FOOT_METRES);
        expect(protocol.rolloutM).toBe(0.3048);
        expect(result.acceleration100WithRolloutS).toBeCloseTo(result.acceleration100S! - result.oneFootRolloutTimeS!, 12);
      }
      if (definition.reference.topSpeedBasis === 'estimate') expect(result.referenceTopSpeedKmh).toBeNull();
      if (dossier.performance.customerLimiterKmh) {
        expect(definition.reference.customerLimiterKmh).toBe(dossier.performance.customerLimiterKmh.value);
        expect(result.referenceTopSpeedKmh).toBe(dossier.performance.customerLimiterKmh.value);
      }
    }
    const aurora = register.vehicles.find(value => value.id === 'aurora-e')!;
    expect(aurora.performance.customerLimiterKmh!.value).toBe(352);
    expect(aurora.performance.measuredTopSpeedKmh!.value).toBe(412);
    expect(register.vehicles.find(value => value.id === 'northstar-rs')!.performance.acceleration100).toBeNull();
    expect(register.vehicles.find(value => value.id === 'boreal-absolut')!.performance.acceleration200).toBeNull();
  });

  it('verifies the retained NHTSA bytes and parses the actual restricted Speedtail model-year row', () => {
    const metadata = JSON.parse(readFileSync(directory + 'sources/nhtsa-show-display-reacquired.json', 'utf8')) as {
      bytes: number; sha256: string; scope: string; matches: { worksheet: string; row: string; values: string[] }[];
    };
    const bytes = readFileSync(directory + 'sources/show-display-eligible-2026-03-17.xlsx');
    expect(bytes.length).toBe(metadata.bytes);
    expect(hash(bytes)).toBe(metadata.sha256);
    const entries = readOfficeEntries(bytes);
    const shared = [...entries.get('xl/sharedStrings.xml')!.matchAll(/<si>([\s\S]*?)<\/si>/g)]
      .map(match => [...match[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(text => xmlText(text[1]!)).join(''));
    const xml = entries.get('xl/worksheets/sheet1.xml')!;
    const matching: { row: string; values: string[] }[] = [];
    for (const row of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const values = [...row[2]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map(cell => {
        const value = /<v>([\s\S]*?)<\/v>/.exec(cell[2]!)?.[1] ?? '';
        return /\bt="s"/.test(cell[1]!) ? shared[Number(value)]! : xmlText(value);
      });
      if (values.includes('McLaren') && values.includes('Speedtail')) matching.push({ row: row[1]!, values });
    }
    expect(matching).toEqual([{ row: '62', values: ['2020', 'McLaren', 'Speedtail'] }]);
    expect(metadata.matches.map(({ row, values }) => ({ row, values }))).toEqual(matching);
    expect(metadata.scope).toContain('Restricted Show or Display');
    const dossier = register.vehicles.find(value => value.id === 'longbow-gt')!;
    expect(dossier.legality.sourceIds).toContain('nhtsa-instructions');
    expect(dossier.legality.scope).toContain('does not confer unrestricted FMVSS certification');
    expect(dossier.legality.scope).toContain('EPA');
  });
});
