import type { VehicleDefinition } from './types';

export interface ReferenceParameterFact {
  value: number;
  unit: string;
  sourceId: string;
  note: string;
  conversion?: { factor: number };
}
export interface ParameterDossier {
  id: string;
  parameterFacts: Record<string, ReferenceParameterFact>;
}
export interface ParameterProvenance {
  parameter: string;
  value: unknown;
  unit: string;
  classification: 'reference-claim' | 'estimated';
  confidence: 'published-reference-value' | 'engineering-estimate';
  sourceId: string | null;
  referenceValue: number | null;
  referenceUnit: string | null;
  conversionFactor: number | null;
  note: string;
}
export interface VehicleParameterProvenance {
  vehicleId: string;
  parameters: ParameterProvenance[];
}

const presentationKeys = new Set([
  'id', 'name', 'description', 'baseColor', 'silhouette', 'bodyStyle', 'emergencyRole', 'reference', 'sourcedParameters',
]);
const units: Record<string, string> = {
  propulsion: 'configuration', drivetrain: 'configuration', turbocharged: 'boolean', cylinders: 'count',
  massKg: 'kg', lengthM: 'm', widthM: 'm', heightM: 'm', wheelbaseM: 'm', trackM: 'm',
  cogHeightM: 'm', frontWeightFraction: 'fraction', wheelRadiusM: 'm', peakPowerW: 'W',
  peakTorqueNm: 'Nm', idleRpm: 'rpm', redlineRpm: 'rpm', gearRatios: 'ratio',
  finalDrive: 'ratio', torqueCurve: 'normalized rpm and torque pairs', dragAreaM2: 'm²',
  downforceAreaM2: 'm²', fuelCapacityL: 'L', batteryCapacityKwh: 'kWh', stockTopSpeedMps: 'm/s',
  boostedEnvelopeMps: 'm/s', springRateNPerM: 'N/m', dampingNsPerM: 'N·s/m',
  suspensionTravelM: 'm', tyreGrip: 'coefficient', corneringStiffnessNPerRad: 'N/rad',
  maxBrakeForceN: 'N', maxSteerRad: 'rad',
};
const estimateNotes: Record<string, string> = {
  massKg: 'Adopted game mass; no comparable as-tested reference mass established in this dossier.',
  lengthM: 'Original body and collision-hull dimension, not an exact replica measurement.',
  widthM: 'Original body and collision-hull dimension, not an exact replica measurement.',
  heightM: 'Original body and collision-hull dimension, not an exact replica measurement.',
  wheelbaseM: 'Original chassis axle spacing; reference dimensional equality is not asserted.',
  trackM: 'Original chassis track width; effective contact geometry is estimated.',
  cogHeightM: 'Estimated chassis centre of gravity, not a manufacturer mass-property measurement.',
  frontWeightFraction: 'Estimated static axle weight split; actual load transfer and contact forces are simulated.',
  wheelRadiusM: 'Estimated loaded wheel radius; not a complete model of reference tyre deflection.',
  peakPowerW: 'Adopted estimated output; source bounds or configuration ambiguity prevent an exact-source label.',
  peakTorqueNm: 'Estimated effective aggregate torque; not a measured reference torque curve.',
  idleRpm: 'Estimated control parameter.',
  redlineRpm: 'Estimated powertrain speed bound.',
  gearRatios: 'Estimated effective ratios, not measured reference gearing.',
  finalDrive: 'Estimated aggregate reduction; does not recreate individual reference gearbox ratios.',
  torqueCurve: 'Calibrated effective map, not a manufacturer or dynamometer motor map.',
  dragAreaM2: 'Estimated drag area for the original body and selected aero state.',
  downforceAreaM2: 'Estimated effective downforce area; no reference aero map is claimed.',
  fuelCapacityL: 'Adopted simulation capacity; no exact-source classification established here.',
  batteryCapacityKwh: 'Adopted simulation capacity; usable and gross reference capacity are not assumed equivalent.',
  stockTopSpeedMps: 'Estimated stock simulation envelope; not a measured production-car maximum.',
  boostedEnvelopeMps: 'Deliberately fictional nitro envelope, never a real-car specification.',
  springRateNPerM: 'Estimated suspension spring rate per wheel.',
  dampingNsPerM: 'Estimated effective suspension damping per wheel.',
  suspensionTravelM: 'Estimated available wheel travel.',
  tyreGrip: 'Calibrated effective peak friction; no manufacturer tyre curve is reproduced.',
  corneringStiffnessNPerRad: 'Estimated nominal axle stiffness at half the supported vehicle load.',
  maxBrakeForceN: 'Estimated aggregate braking-force control bound.',
  maxSteerRad: 'Estimated road-wheel steering limit.',
};

/** Enumerates every mechanical property so new unclassified fields fail instead of disappearing. */
export function mechanicalParameters(definition: VehicleDefinition): [string, unknown][] {
  return Object.entries(definition).filter(([key]) => !presentationKeys.has(key)).sort(([a], [b]) => a.localeCompare(b));
}

/** Numeric provenance is separate from calibration: a source claim is not proof the car matches it. */
export function buildParameterProvenance(
  definitions: readonly VehicleDefinition[],
  dossiers: readonly ParameterDossier[],
): VehicleParameterProvenance[] {
  const byId = new Map(dossiers.map(dossier => [dossier.id, dossier]));
  if (byId.size !== dossiers.length) throw new Error('Duplicate reference dossier');
  return definitions.map(definition => {
    const dossier = byId.get(definition.id);
    if (!dossier) throw new Error('Missing reference dossier: ' + definition.id);
    const mechanics = mechanicalParameters(definition);
    for (const sourced of definition.sourcedParameters) {
      if (!mechanics.some(([key]) => key === sourced)) throw new Error('Unknown sourced parameter: ' + sourced);
    }
    return {
      vehicleId: definition.id,
      parameters: mechanics.map(([parameter, value]) => {
        const unit = units[parameter];
        if (!unit) throw new Error('Unclassified mechanical parameter: ' + parameter);
        const sourced = definition.sourcedParameters.includes(parameter);
        const fact = dossier.parameterFacts[parameter];
        if (sourced && !fact) throw new Error('Missing parameter source: ' + definition.id + '/' + parameter);
        if (sourced && (typeof value !== 'number' || !Number.isFinite(value))) {
          throw new Error('Sourced numeric parameter is invalid: ' + parameter);
        }
        let note = sourced ? fact.note : (estimateNotes[parameter] ??
          'Original archetype configuration; no numeric calibration or manufacturer control implementation is implied.');
        if (!sourced && parameter === 'batteryCapacityKwh' && (definition.id === 'aurora-e' || definition.id === 'vesper-e')) {
          const referencePack = dossier.parameterFacts.batteryCapacityKwh?.value;
          note = `Reference pack ${referencePack} kWh. The game runs ${value} kWh so the car crosses the stage between charging stops like the petrol cars; the reference figure stays in the vehicle's reference notes.`;
        }
        if (!sourced && definition.id === 'aurora-e' && parameter === 'finalDrive') {
          note = 'Equivalent reduction = published 13430 Nm wheel torque / (2340 Nm motor torque × estimated 0.95 efficiency). This is estimated aggregate gearing, not a published ratio.';
        }
        return {
          parameter, value, unit,
          classification: sourced ? 'reference-claim' : 'estimated',
          confidence: sourced ? 'published-reference-value' : 'engineering-estimate',
          sourceId: sourced ? fact.sourceId : null,
          referenceValue: sourced ? fact.value : null,
          referenceUnit: sourced ? fact.unit : null,
          conversionFactor: sourced ? (fact.conversion?.factor ?? 1) : null,
          note,
        };
      }),
    };
  });
}
