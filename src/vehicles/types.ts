/** All vehicle quantities use SI unless the property includes a different unit. */
export type Propulsion = 'combustion' | 'hybrid' | 'electric';
export type Drivetrain = 'rwd' | 'awd';
export type Vec3 = { x: number; y: number; z: number };
export type WheelId = 'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight';
export const WHEEL_IDS: readonly WheelId[] = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'];
export type EvidenceKind = 'manufacturer-claim' | 'manufacturer-measured' | 'estimate' | 'unverified';
export type AccelerationTiming = 'standing-start' | 'one-foot-rollout' | 'undisclosed';
export interface ReferenceTestProtocol {
  timing: AccelerationTiming;
  tyres: string | null;
  surface: string | null;
  fuel: string;
  verification: string;
  source: string;
  limitations: string;
}
export interface TorqueCurvePoint { normalizedRpm: number; torqueRatio: number }
export interface ReferenceEvidence {
  trim: string;
  year: number;
  sources: readonly string[];
  legality: string;
  legalityVerified: boolean;
  jurisdiction: string;
  acquired: string;
  measuredTopSpeedKmh: number | null;
  claimedTopSpeedKmh: number | null;
  customerLimiterKmh: number | null;
  acceleration100Seconds: number | null;
  acceleration200Seconds: number | null;
  accelerationKind: EvidenceKind;
  acceleration300Seconds?: number;
  legalityBasis?: 'manufacturer-homologation' | 'manufacturer-road-use-offer' | 'government-restricted-import';
  productionStatus?: 'customer-production';
  productionEvidence?: string;
  dossierPath?: string;
  accelerationProtocol?: ReferenceTestProtocol;
  topSpeedBasis?: 'customer-limiter' | 'manufacturer-stock-claim' | 'estimate';
  braking100To0M?: number;
  notes: string;
}
export interface VehicleDefinition {
  id: string;
  name: string;
  description: string;
  propulsion: Propulsion;
  drivetrain: Drivetrain;
  turbocharged: boolean;
  cylinders: number;
  massKg: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelbaseM: number;
  trackM: number;
  cogHeightM: number;
  frontWeightFraction: number;
  wheelRadiusM: number;
  peakPowerW: number;
  peakTorqueNm: number;
  idleRpm: number;
  redlineRpm: number;
  gearRatios: readonly number[];
  finalDrive: number;
  torqueCurve?: readonly TorqueCurvePoint[];
  dragAreaM2: number;
  downforceAreaM2: number;
  fuelCapacityL: number;
  batteryCapacityKwh: number;
  stockTopSpeedMps: number;
  boostedEnvelopeMps: number;
  springRateNPerM: number;
  dampingNsPerM: number;
  /** Most a wheel carries, times the car's whole weight (1.5 unless given). */
  wheelLoadLimit?: number;
  suspensionTravelM: number;
  tyreGrip: number;
  /** Estimated nominal stiffness of one axle at half the supported vehicle load. */
  corneringStiffnessNPerRad: number;
  maxBrakeForceN: number;
  maxSteerRad: number;
  baseColor: string;
  /** Sourcing notes shown with the car's data: conflicts between maker figures, and what is estimated. */
  notes?: string;
  bodyStyle?: 'hypercar' | 'sedan' | 'estate' | 'van' | 'truck' | 'motorcycle';
  emergencyRole?: 'police';
  silhouette: 'longtail' | 'wedge' | 'sculpted' | 'canopy' | 'tourer' | 'spider';
  reference: ReferenceEvidence;
  /** Only properties backed by cited reference material appear here. Everything else is estimated. */
  sourcedParameters: readonly string[];
}
export interface VehicleAssists {
  abs: boolean;
  traction: boolean;
  stability: boolean;
  automaticGearbox: boolean;
  steering: boolean;
}
export interface VehicleTuning {
  power: number;
  finalDrive: number;
  aero: number;
  suspension: number;
  brakeBias: number;
  tyreCompound: 'road' | 'sport' | 'all-weather';
}
export interface VehicleCosmetics {
  paint: string;
  metallic: number;
  wheelColor: string;
  stripe: boolean;
}
export interface VehicleInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake?: boolean;
  nitro?: boolean;
  performanceMode?: boolean;
  /** Reverse gear selected: throttle drives the car backwards at a bounded reverse speed. */
  reverse?: boolean;
  /** Rising-edge commands. Do not hold true on successive simulation ticks. */
  shiftUp?: boolean;
  shiftDown?: boolean;
  cruiseToggle?: boolean;
}
export interface DamageState {
  flats?:Partial<Record<WheelId,number>>;
  dents?: number[];
  /** World position and orientation for four wheels and two bumpers. */
  loose?: number[];
  /** Fraction of durability used. Absent in legacy saves. */
  loss?: number;
  structure: number;
  body: number;
  powertrain: number;
  cooling: number;
  brakes: number;
  aero: number;
  suspension: number;
  wheels: Record<WheelId, number>;
}
/** Wear from driving, 0 as new to 1 worn right through (wear.ts). The tyres' is WheelState.wear. */
export interface VehicleWear { engine: number; brakes: number; suspension: number }
export interface WheelState {
  angularSpeedRad: number;
  angleRad: number;
  compressionM: number;
  normalLoadN: number;
  slipRatio: number;
  slipAngleRad: number;
  temperatureC: number;
  wear: number;
  grounded: boolean;
}
export type ServicePhase = 'idle' | 'requested' | 'approaching' | 'connecting' | 'transferring' | 'complete' | 'cancelled';
export interface ServiceState {
  phase: ServicePhase;
  mode: 'mobile' | 'stationary';
  resource: 'fuel' | 'electric';
  phaseTimeS: number;
  deliveredL: number;
  deliveredKwh: number;
  cooldownS: number;
  reason: string;
  /**
   * The fictional refuelling truck of a mobile service while it is on the road with the car
   * (src/vehicles/support-truck.ts). Where it is relative to the car along the route, which side
   * it runs on and its own speed; x, y, z and heading are its drawn pose in the route frame.
   */
  truck?: SupportTruckState;
}
export interface SupportTruckState {
  /** Its logical position is beyond the available route; never draw or collide with a clamped pose. */
  outsideRoute?: boolean;
  /** Along the route from the car's chainage (negative: behind it). */
  gapM: number;
  speedMps: number;
  /** -1 on the car's left, 1 on its right. */
  side: -1 | 1;
  /** Lateral offset of its centre from the route centre line, positive right. */
  lateralM: number;
  x: number; y: number; z: number; heading: number;
  /** The hose arm's travel: 0 folded away, 1 with its nozzle in the car's filler. */
  boom: number;
  /** Drawing only, and absent in saves and replays from before 23 December 2026: how it stands on the road
   * (pitch and roll included), how far each wheel sits up (+) or down from that, axle by axle, left then
   * right, its turn into a sideways move, and how far its wheels have rolled. */
  rotation?: { x: number; y: number; z: number; w: number };
  wheels?: number[]; yawRad?: number; rolledM?: number;
}
export interface VehicleState {
  crewTime?:number;
  doorAngle?:number;
  outside?:boolean;
  draft?:number;
  collapse?:import('./crumple').Collapse;
  loading?: number;
  rearOpen?: number;
  carriedBy?: string;
  hitches?:number[];
  /** Relative centre and rotation, world velocities and four spring deflections per trailer. */
  trailerPoses?:number[];
  definitionId: string;
  position: Vec3;
  /** Present after authoritative 3D integration; retained by checkpoints. */
  rotation?: { x: number; y: number; z: number; w: number };
  verticalSpeedMps?: number;
  angularVelocity?: Vec3;
  heading: number;
  speedMps: number;
  lateralSpeedMps: number;
  yawRate: number;
  accelerationMps2: number;
  lateralAccelerationMps2: number;
  steeringAngleRad: number;
  engineRpm: number;
  gear: number;
  shiftCooldownS: number;
  turboSpool: number;
  fuelL: number;
  batteryKwh: number;
  fuelUsedL: number;
  energyUsedKwh: number;
  energyRegeneratedKwh: number;
  nitro: number;
  nitroActive: boolean;
  nitroCooldownS: number;
  temperatureC: number;
  brakeTemperatureC: number;
  damage: DamageState;
  /** Absent in older saves: as new. */
  film?: import('./road-film').RoadFilm;
  wear?: VehicleWear;
  destroyed: boolean;
  cruiseActive: boolean;
  cruiseTargetMps: number;
  cruiseIntegral: number;
  limiterEnabled: boolean;
  limiterTargetMps: number;
  assists: VehicleAssists;
  tuning: VehicleTuning;
  cosmetics: VehicleCosmetics;
  wheels: Record<WheelId, WheelState>;
  service: ServiceState;
  distanceM: number;
  peakSpeedMps: number;
  elapsedS: number;
}
export interface WheelContact {
  /** Local tyre friction relative to the weather-adjusted road. */
  gripScale?: number;
  grounded: boolean;
  compressionM: number;
  compressionVelocityMps: number;
  /** Dot of unit suspension-up and surface normal; supported rays require > 0.2. Omitted fixtures assume 1. */
  suspensionNormalDot?: number;
  grip?: number;
}
export interface VehicleEnvironment {
  roadEdge?: { x:number; z:number; half:number; sin:number; cos:number; at:number };
  precipitation?: {kind:string; intensity:number; wetness:number};
  /** Share (0 to 1) of the extra grip, downforce and spring rate that only the autopilot gets (autodrive-help.ts). */
  autodriveHelp?: number;
  grip?: number;
  airDensity?: number;
  gradeRad?: number;
  ambientTemperatureC?: number;
  windForwardMps?: number;
  grounded?: boolean;
  /** Off the road: tyres and suspension wear faster (wear.ts). */
  rough?: boolean;
  wheelContacts?: Partial<Record<WheelId, WheelContact>>;
  /** Rapier supplies this before forces are evaluated. No transform teleportation. */
  externalMotion?: {
    position: Vec3;
    heading: number;
    speedMps: number;
    lateralSpeedMps: number;
    yawRate: number;
  };
  /** false: force-only mode; Rapier integrates chassis position/velocity. */
  integrateMotion?: boolean;
  service?: {
    partnerPresent: boolean;
    resource: 'fuel' | 'electric';
    relativeSpeedMps: number;
    distanceM: number;
    atStation: boolean;
    /**
     * Litres or kWh the player can pay for now (src/app/service-bill.ts). Rivals have none: no limit, and their crew also
     * replaces the worn parts at a station, which the player pays for separately (src/app/repair.ts).
     */
    maxAmount?: number;
  };
}
export interface WheelForce {
  id: WheelId;
  positionLocalM: Vec3;
  /** Components along contact right, contact normal, and contact forward. */
  forceLocalN: Vec3;
  grounded: boolean;
}
export interface VehicleTelemetry {
  longitudinalForceN: number;
  lateralForceN: number;
  yawTorqueNm: number;
  driveForceN: number;
  brakeForceN: number;
  dragForceN: number;
  downforceN: number;
  rollingForceN: number;
  powerW: number;
  regenPowerW: number;
  throttle: number;
  brake: number;
  tyreGrip: number;
  wheelForces: WheelForce[];
  /** The tyres, not the powertrain, are limiting drive: at least 15 % of the requested drive force was cut. */
  driveGripLimited?: boolean;
}
