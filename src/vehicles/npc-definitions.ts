import type { ReferenceEvidence, VehicleDefinition } from './types';

const reference = (description: string): ReferenceEvidence => ({
  trim: description, year: 2026, sources: [],
  legality: 'Original fictional background vehicle; no manufacturer, road-certification or measured-performance claim.',
  legalityVerified: false, jurisdiction: 'Fictional simulation archetype', acquired: '2026-12-07',
  measuredTopSpeedKmh: null, claimedTopSpeedKmh: null, customerLimiterKmh: null,
  acceleration100Seconds: null, acceleration200Seconds: null, accelerationKind: 'estimate',
  notes: 'Dimensions, mass, drivetrain, tires, thermal behavior and all performance parameters are engineering estimates for this original civilian/police archetype. Not a player hypercar or a copy of a real vehicle.',
});
const base: VehicleDefinition = {
  id: 'traffic-sedan', name: 'Alder Sedan', description: 'Original ordinary four-door civilian sedan.',
  bodyStyle: 'sedan', silhouette: 'tourer', propulsion: 'combustion', drivetrain: 'awd', turbocharged: true, cylinders: 4,
  massKg: 1500, lengthM: 4.6, widthM: 1.82, heightM: 1.45, wheelbaseM: 2.7, trackM: 1.56,
  cogHeightM: .54, frontWeightFraction: .55, wheelRadiusM: .315,
  peakPowerW: 115000, peakTorqueNm: 260, idleRpm: 780, redlineRpm: 6500,
  gearRatios: [3.7, 2.2, 1.5, 1.12, .86, .68], finalDrive: 3.3,
  dragAreaM2: .67, downforceAreaM2: 0, fuelCapacityL: 55, batteryCapacityKwh: 0,
  stockTopSpeedMps: 205 / 3.6, boostedEnvelopeMps: 215 / 3.6,
  springRateNPerM: 33000, dampingNsPerM: 3200, suspensionTravelM: .22,
  tyreGrip: .95, corneringStiffnessNPerRad: 78000, maxBrakeForceN: 18000, maxSteerRad: .61,
  baseColor: '#d5d9d7', reference: reference('Original fictional Alder civilian sedan'), sourcedParameters: [],
};
function npc(config: Partial<VehicleDefinition> & Pick<VehicleDefinition, 'id' | 'name' | 'description' | 'bodyStyle'>): VehicleDefinition {
  return Object.freeze({ ...base, ...config, reference: reference(`Original fictional ${config.name}`), sourcedParameters: [] });
}
/** Separate from the ten immediately selectable player cars. No civilian body is a hypercar stand-in. */
export const NPC_VEHICLES: readonly VehicleDefinition[] = [
  npc({ id: 'traffic-sedan', name: 'Alder Sedan', description: 'Ordinary four-door civilian transport with modest power and road tires.', bodyStyle: 'sedan' }),
  npc({ id: 'traffic-estate', name: 'Alder Estate', description: 'A practical five-door estate with a long cargo roof.', bodyStyle: 'estate',
    massKg: 1740, lengthM: 4.9, widthM: 1.88, heightM: 1.51, wheelbaseM: 2.83, trackM: 1.6, cogHeightM: .57,
    peakPowerW: 130000, peakTorqueNm: 300, dragAreaM2: .74, fuelCapacityL: 60, stockTopSpeedMps: 200 / 3.6, boostedEnvelopeMps: 210 / 3.6,
    springRateNPerM: 38000, dampingNsPerM: 3700, maxBrakeForceN: 20500, baseColor: '#657e79' }),
  npc({ id: 'traffic-van', name: 'Harbour Van', description: 'An upright civilian cargo van with a high roof and enclosed load bay.', bodyStyle: 'van',
    drivetrain: 'rwd', massKg: 2700, lengthM: 5.5, widthM: 2.03, heightM: 2.35, wheelbaseM: 3.3, trackM: 1.72, cogHeightM: .92,
    frontWeightFraction: .49, wheelRadiusM: .37, peakPowerW: 112000, peakTorqueNm: 350, redlineRpm: 4600,
    gearRatios: [4.5, 2.7, 1.7, 1.24, .94, .73], finalDrive: 3.6, dragAreaM2: 1.25, fuelCapacityL: 80,
    stockTopSpeedMps: 155 / 3.6, boostedEnvelopeMps: 165 / 3.6, springRateNPerM: 58000, dampingNsPerM: 5300,
    suspensionTravelM: .25, tyreGrip: .9, corneringStiffnessNPerRad: 112000, maxBrakeForceN: 29000, maxSteerRad: .58, baseColor: '#d3d6d0' }),
  npc({ id: 'traffic-truck', name: 'Prairie Rigid Truck', description: 'An original two-axle rigid freight truck with a separate cab and enclosed box body.', bodyStyle: 'truck',
    drivetrain: 'rwd', cylinders: 6, massKg: 16000, lengthM: 12, widthM: 2.55, heightM: 3.8, wheelbaseM: 6.4, trackM: 2.07,
    cogHeightM: 1.38, frontWeightFraction: .37, wheelRadiusM: .51, peakPowerW: 240000, peakTorqueNm: 1450, idleRpm: 650, redlineRpm: 2800,
    gearRatios: [9, 6.9, 5.5, 4.3, 3.4, 2.7, 2.1, 1.7, 1.3, 1, .81, .67], finalDrive: 4.1, dragAreaM2: 5.5, fuelCapacityL: 350,
    stockTopSpeedMps: 90 / 3.6, boostedEnvelopeMps: 95 / 3.6, springRateNPerM: 300000, dampingNsPerM: 26000,
    suspensionTravelM: .34, tyreGrip: .85, corneringStiffnessNPerRad: 450000, maxBrakeForceN: 125000, maxSteerRad: .55, baseColor: '#536777' }),
  npc({ id: 'police-sedan', name: 'Aca Police Interceptor', description: 'An original fictional pursuit sedan; no real agency identity or operational specification.', bodyStyle: 'sedan', emergencyRole: 'police',
    massKg: 1840, lengthM: 5.0, widthM: 1.91, heightM: 1.5, wheelbaseM: 2.93, trackM: 1.66, cogHeightM: .58, cylinders: 6,
    peakPowerW: 225000, peakTorqueNm: 460, gearRatios: [4.7, 3.1, 2.1, 1.67, 1.29, 1, .84, .67], finalDrive: 3.15,
    dragAreaM2: .79, fuelCapacityL: 72, stockTopSpeedMps: 245 / 3.6, boostedEnvelopeMps: 260 / 3.6,
    springRateNPerM: 42000, dampingNsPerM: 4200, tyreGrip: 1.07, corneringStiffnessNPerRad: 110000, maxBrakeForceN: 24000, baseColor: '#253e49' }),
  npc({ id: 'police-electric', name: 'Aca Police Electric', description: 'An original fictional electric pursuit sedan with an unbranded emergency light bar.', bodyStyle: 'sedan', emergencyRole: 'police',
    propulsion: 'electric', turbocharged: false, cylinders: 0, massKg: 2180, lengthM: 4.93, widthM: 1.94, heightM: 1.48, wheelbaseM: 2.95,
    trackM: 1.68, cogHeightM: .51, frontWeightFraction: .49, wheelRadiusM: .35, peakPowerW: 300000, peakTorqueNm: 650, idleRpm: 0, redlineRpm: 16000,
    gearRatios: [1], finalDrive: 9, dragAreaM2: .65, fuelCapacityL: 0, batteryCapacityKwh: 82,
    stockTopSpeedMps: 230 / 3.6, boostedEnvelopeMps: 245 / 3.6, springRateNPerM: 49000, dampingNsPerM: 4700,
    tyreGrip: 1.08, corneringStiffnessNPerRad: 120000, maxBrakeForceN: 28500, baseColor: '#d3ddd9' }),
  npc({ id: 'police-interceptor', name: 'Aca Police Pursuit', description: 'An original fictional high-speed pursuit saloon kept for the bigger chases; no real agency identity.', bodyStyle: 'sedan', emergencyRole: 'police',
    cylinders: 8, massKg: 1860, lengthM: 4.95, widthM: 1.96, heightM: 1.42, wheelbaseM: 2.92, trackM: 1.7, cogHeightM: .48, frontWeightFraction: .5, wheelRadiusM: .315,
    peakPowerW: 560000, peakTorqueNm: 820, idleRpm: 800, redlineRpm: 7600, gearRatios: [3.6, 2.4, 1.75, 1.36, 1.08, .87], finalDrive: 2.9,
    dragAreaM2: .6, downforceAreaM2: .7, fuelCapacityL: 85, stockTopSpeedMps: 345 / 3.6, boostedEnvelopeMps: 355 / 3.6,
    springRateNPerM: 62000, dampingNsPerM: 5600, suspensionTravelM: .2, tyreGrip: 1.28, corneringStiffnessNPerRad: 150000, maxBrakeForceN: 34000, baseColor: '#1d3038' }),
  // Mass with the rider aboard. Four contact points close together and a very low centre of mass stand in for a
  // rider holding the machine up, in any turn the tyres can hold; the lean into a bend is drawn, not simulated.
  npc({ id: 'police-motorcycle', name: 'Aca Police Rider', description: 'An original fictional pursuit motorcycle and rider: quick off the mark and narrow enough to pass between lanes.', bodyStyle: 'motorcycle', emergencyRole: 'police',
    drivetrain: 'rwd', turbocharged: false, cylinders: 2, massKg: 345, lengthM: 2.3, widthM: .95, heightM: 1.66, wheelbaseM: 1.56, trackM: .66, cogHeightM: .2, frontWeightFraction: .5, wheelRadiusM: .31,
    peakPowerW: 152000, peakTorqueNm: 142, idleRpm: 1200, redlineRpm: 11000, gearRatios: [3.3, 2.5, 2.05, 1.75, 1.55, 1.42], finalDrive: 3.05,
    dragAreaM2: .4, fuelCapacityL: 26, stockTopSpeedMps: 290 / 3.6, boostedEnvelopeMps: 300 / 3.6,
    springRateNPerM: 20000, dampingNsPerM: 1700, suspensionTravelM: .18, tyreGrip: 1.15, corneringStiffnessNPerRad: 26000, maxBrakeForceN: 4600, maxSteerRad: .5, baseColor: '#d8e0dc' }),
];

function response(id:string,source:string,name:string,massKg:number,limit:number):VehicleDefinition{
 const v=NPC_VEHICLES.find(d=>d.id===source)!,ratio=massKg/v.massKg;
 return {...v,id,name,description:name,reference:reference(name),massKg,emergencyRole:'police',
   baseColor:'#1c3343',stockTopSpeedMps:limit,boostedEnvelopeMps:limit,
   springRateNPerM:v.springRateNPerM*ratio,dampingNsPerM:v.dampingNsPerM*ratio,maxBrakeForceN:v.maxBrakeForceN*ratio};
}
/** Shorter and lower than a freight truck, and much heavier than a car: they block a road and are not moved aside easily. */
function heavyResponse(id:string,name:string,description:string,massKg:number,limit:number,body:Pick<VehicleDefinition,'lengthM'|'widthM'|'heightM'|'wheelbaseM'|'trackM'|'cogHeightM'|'frontWeightFraction'|'wheelRadiusM'>):VehicleDefinition{
 return {...response(id,'traffic-truck',name,massKg,limit),description,baseColor:'#111c25',...body};
}
export const RESPONSE_FLEET=[
 response('police-van','traffic-van','Response van',3800,32),
 heavyResponse('police-swat','Tactical truck','An original armoured crew truck for the highest response levels.',11500,27,{lengthM:7.4,widthM:2.5,heightM:3.05,wheelbaseM:4.3,trackM:2.04,cogHeightM:1.2,frontWeightFraction:.46,wheelRadiusM:.51}),
 heavyResponse('police-armoured','Armoured carrier','An original six-wheeled armoured carrier with a low sloped hull and no weapons.',17500,23,{lengthM:6.9,widthM:2.7,heightM:2.6,wheelbaseM:3.9,trackM:2.24,cogHeightM:1.1,frontWeightFraction:.48,wheelRadiusM:.56})
];

import {tow} from '../trials/pack-5';
function serviceUnit(id:string,source:string,name:string,mass:number,limit:number,baseColor:string):VehicleDefinition{
 const def=response(id,source,name,mass,limit);
 delete def.emergencyRole;
 def.baseColor=baseColor;
 if(tow!=='now'){
   const medical=id==='aid-ambulance',pump=id==='aid-fire';
   Object.assign(def,{lengthM:medical?6.8:pump?9.1:8.6,widthM:medical?2.26:2.5,
     heightM:medical?2.92:pump?3.24:2.74,wheelbaseM:medical?4.1:pump?5.1:5.3,
     trackM:medical?1.84:2.01,frontWeightFraction:medical?.48:pump?.46:.43,
     cogHeightM:medical?.91:pump?1.18:1.02,wheelRadiusM:medical?.39:.5});
 }
 return def;
}
export const SERVICE_FLEET=[
 serviceUnit('aid-ambulance','traffic-van','Medical response',4450,34,'#e9f4ed'),
 serviceUnit('aid-fire','traffic-truck','Fire response',16700,25,'#b52821'),
 serviceUnit('aid-tow','traffic-truck','Road recovery',11000,24,'#e4a225')
];
