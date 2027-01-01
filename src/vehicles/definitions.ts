import type { ReferenceEvidence, VehicleDefinition } from './types';
import { NPC_VEHICLES, RESPONSE_FLEET, SERVICE_FLEET } from './npc-definitions';
export { NPC_VEHICLES } from './npc-definitions';

const source = (trim: string, year: number, urls: string[], extra: Partial<ReferenceEvidence> = {}): ReferenceEvidence => ({
  trim, year, sources: urls, legality: 'Manufacturer road-car presentation; individual jurisdiction certification remains to be collected.',
  legalityVerified: false, jurisdiction: 'Certification dossier pending', acquired: '2026-12-07',
  measuredTopSpeedKmh: null, claimedTopSpeedKmh: null, customerLimiterKmh: null,
  acceleration100Seconds: null, acceleration200Seconds: null, accelerationKind: 'unverified',
  notes: 'Original fictional vehicle. Unlisted mechanical values are engineering estimates, not measurements of the reference car.', ...extra,
});
const referenceProfiles: Readonly<Record<string, Partial<ReferenceEvidence>>> = {
  "atlas-v16": {
    "trim": "Bugatti Chiron Super Sport, customer Top Speed configuration",
    "legalityBasis": "manufacturer-homologation",
    "legality": "Manufacturer technical sheet describes coverage under Chiron homologation; not an individual VIN or all-jurisdiction certification.",
    "jurisdiction": "European manufacturer homologation documentation",
    "productionEvidence": "Manufacturer customer offer from EUR 3.2 million net and early-2022 deliveries.",
    "acceleration100Seconds": 2.4,
    "acceleration200Seconds": 5.8,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "customer-limiter",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": "Bugatti-specific Michelin Pilot Sport Cup 2",
      "surface": null,
      "fuel": "Exact test fuel grade undisclosed",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://bugatti-newsroom.imgix.net/6673edce31d99cf64fc74087/211122_BU_Chiron%20Super%20Sport_ENG.pdf",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "braking100To0M": 33,
    "notes": "Later sheet's 5.8 s to 200 differs from launch 5.5 s. Maker 1176/1177 kW are differing rounding. Sheet 1995 kg is base-homologation DIN mass excluding the stated 23 kg reduction. The 300+ record configuration is excluded.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#atlas-v16",
    "sources": [
      "https://bugatti-newsroom.imgix.net/6673edce31d99cf64fc74087/211122_BU_Chiron%20Super%20Sport_ENG.pdf",
      "https://newsroom.bugatti.com/en/press-releases/the-bugatti-chiron-super-sport-the-quintessence-of-luxury-and-speed"
    ]
  },
  "northstar-rs": {
    "trim": "Koenigsegg Agera RS, base gasoline powertrain without 1 MW upgrade",
    "legalityBasis": "manufacturer-homologation",
    "productionEvidence": "Manufacturer records 25 customer cars during 2015–2018.",
    "acceleration100Seconds": null,
    "acceleration200Seconds": null,
    "topSpeedBasis": "estimate",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Base gasoline, not optional 1 MW record upgrade",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://www.koenigsegg.com/technical-specifications-agera-rs",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Maker page conflicts: 865 kW/1160 hp/1280 Nm powertrain versus 960 hp/1100 Nm performance section. Acceleration targets are quarantined. The customer record is separate; exact record-car options are not resolved by the current model page. The 430 km/h game envelope is estimated.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#northstar-rs",
    "sources": [
      "https://www.koenigsegg.com/model/agera-rs",
      "https://www.koenigsegg.com/technical-specifications-agera-rs"
    ]
  },
  "boreal-absolut": {
    "trim": "Koenigsegg Jesko Absolut, gasoline configuration",
    "legalityBasis": "manufacturer-road-use-offer",
    "legality": "Manufacturer offers the production road-car configuration; this verifies the scope of that offer, not every individual registration.",
    "jurisdiction": "Manufacturer customer road-car offer",
    "productionEvidence": "Manufacturer 2024 release identifies the Absolut as a homologated standard production trim; 2025 release discusses software rollout to customer Absolut cars.",
    "topSpeedBasis": "estimate",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "1280 bhp gasoline, not 1600 bhp E85",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://www.koenigsegg.com/model/jesko-absolut",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Gasoline and E85 outputs differ. The 1500 Nm claim does not establish a gasoline torque curve. E85 Cup 2 R record configurations and theoretical speeds are excluded. 440 km/h stock envelope is estimated.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#boreal-absolut",
    "sources": [
      "https://www.koenigsegg.com/model/jesko-absolut",
      "https://news.cision.com/koenigsegg/r/koenigsegg-jesko-absolut-breaks-0-400-0-km-h-record---again---plus-three-more-%2Cc4009649",
      "https://news.cision.com/koenigsegg/r/koenigsegg-reclaims-0-400-0-km-h-world-record-with-jesko-absolut%2Cc4216801",
      "https://www.koenigsegg.com/technical-specifications-jesko-absolut"
    ]
  },
  "meridian-h": {
    "trim": "Koenigsegg Regera production hybrid reference",
    "legalityBasis": "manufacturer-homologation",
    "legality": "Manufacturer states worldwide road homologation; this is not certification for an individual car in every jurisdiction.",
    "jurisdiction": "Worldwide manufacturer homologation statement",
    "productionEvidence": "Manufacturer records 80 production cars.",
    "acceleration100Seconds": 2.8,
    "acceleration200Seconds": 6.6,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "estimate",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "E85 output reference; exact acceleration-test fuel undisclosed",
      "verification": "Manufacturer-headed March 2016 press PDF with manufacturer contact, visually inspected on a third-party archive; official original URL not recovered",
      "source": "https://device.report/m/8e1eb0d5c8c770787b795bcc5c4db845c43e1096dcce5dde8b24e7d9f9806f56.pdf",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "March 2016 production claims are distinct from later hardware and 2023 record conditions. Greater-than 1.11 MW/2000 Nm are not exact peaks; adopted output, curve, hybrid split and 410 km/h envelope remain estimates. Archived manufacturer PDF replaces unsupported Caricos attribution.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#meridian-h",
    "sources": [
      "https://device.report/m/8e1eb0d5c8c770787b795bcc5c4db845c43e1096dcce5dde8b24e7d9f9806f56.pdf",
      "https://news.cision.com/koenigsegg/r/long-live-the-king--the-koenigsegg-regera-sets-a-new-world-record-for-homologated-production-cars-0-%2Cc3788665",
      "https://www.koenigsegg.com/model/regera",
      "https://www.koenigsegg.com/technical-specifications-regera"
    ]
  },
  "aurora-e": {
    "trim": "Rimac Nevera standard production configuration, not Nevera R",
    "legalityBasis": "manufacturer-homologation",
    "legality": "Manufacturer reports EU/US production homologation testing; individual registration remains separate.",
    "jurisdiction": "Manufacturer EU/US homologation programme",
    "productionEvidence": "November 2022 manufacturer release confirms production and worldwide customer deliveries.",
    "acceleration100Seconds": 1.81,
    "acceleration200Seconds": 4.42,
    "acceleration300Seconds": 9.22,
    "accelerationKind": "manufacturer-measured",
    "topSpeedBasis": "customer-limiter",
    "braking100To0M": 28.96,
    "accelerationProtocol": {
      "timing": "one-foot-rollout",
      "tyres": "Road-legal Michelin Cup 2 R",
      "surface": "Non-prepared asphalt at Automotive Testing Papenburg",
      "fuel": "Battery electric; precise starting charge undisclosed",
      "verification": "Manufacturer reports independent Dewesoft/Racelogic measurements; Dewesoft 1.81/4.42/9.22 s selected consistently",
      "source": "https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-sets-23-performance-records-in-a-single-day",
      "limitations": "Exclude exactly 0.3048 m. Reference tyre curves, driver/test mass, atmospheric conditions, battery temperature and factory software are not fully reproduced."
    },
    "notes": "Customer 352 km/h is distinct from supervised 412 km/h. Standard 1408 kW/2340 Nm/120 kWh excludes Nevera R. Equivalent ratio and seven-point curve are explicitly estimated; nitro is fictional.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#aurora-e",
    "sources": [
      "https://www.rimac-automobili.com/nevera/",
      "https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-completes-final-crash-test",
      "https://www.rimac-newsroom.com/press-releases/rimac-automobili/record-breaking-rimac-nevera-hits-412kph-to-become-world-s-fastest-production-ele",
      "https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-sets-23-performance-records-in-a-single-day"
    ]
  },
  "longbow-gt": {
    "trim": "McLaren Speedtail customer Velocity configuration",
    "legalityBasis": "manufacturer-road-use-offer",
    "legality": "UK manufacturer road-car offer; US 2020 Show or Display is restricted eligibility, not unrestricted FMVSS certification or automatic individual registration.",
    "jurisdiction": "UK manufacturer road-car offer and restricted US 2020 import eligibility",
    "productionEvidence": "Manufacturer limited 106-car customer offer and final 2020 powertrain release.",
    "acceleration100Seconds": 3,
    "acceleration200Seconds": 6.6,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "manufacturer-stock-claim",
    "braking100To0M": 32,
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Exact test fuel grade undisclosed",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-speedtail",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Final 1070 PS/1150 Nm/1.647 kWh supersede launch 1050 PS. Current table has an inconsistent bhp conversion. Rollout remains undisclosed; import restrictions are not generalized globally.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#longbow-gt",
    "sources": [
      "https://www.motorshow.me/uploadImages/GalleryDocs/Doc7434.pdf",
      "https://www.nhtsa.gov/sites/nhtsa.gov/files/2026-03/show-display-eligible-03172026.xlsx",
      "https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/how_to_import_show_display_10152012-tag.pdf",
      "https://daytona.co.za/blogs/news/secrets-of-the-speedtail-the-race-bred-electric-drive-and-ground-breaking-battery-technology-in-mclaren-s-hybrid-hyper-gt",
      "https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-speedtail"
    ]
  },
  "monarch-ss": {
    "trim": "Bugatti Veyron 16.4 Super Sport customer configuration",
    "legalityBasis": "manufacturer-road-use-offer",
    "legality": "Manufacturer presents and offers the production Super Sport road car with a separate customer speed limit.",
    "jurisdiction": "Manufacturer road-car commercial presentation",
    "productionEvidence": "2010 public customer offer; later maker history records 48 Super Sport cars.",
    "acceleration100Seconds": 2.5,
    "acceleration200Seconds": 6.7,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "customer-limiter",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Exact test fuel grade undisclosed",
      "verification": "Bugatti 2020 retrospective supplies the Super Sport 2.5 s claim; 2021 Super Sport Legends supplies 6.7 s. Both primary URLs are retained.",
      "source": "https://newsroom.bugatti.com/en/press-releases/bugatti-super-sport-legends",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Customer 415 km/h limit differs from 431.072 km/h record. Rollout and complete acceleration conditions are undisclosed; event-date source conflicts remain distinct.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#monarch-ss",
    "sources": [
      "https://newsroom.bugatti.com/en/press-releases/bugatti-presents-veyron-16-4-super-sport-to-public",
      "https://newsroom.bugatti.com/en/press-releases/bugatti-super-sport-legends",
      "https://newsroom.bugatti.com/en/press-releases/15-years-of-the-bugatti-veyron-164-six-personal-favorites"
    ]
  },
  "vector-h": {
    "trim": "McLaren P1 road car, not GTR",
    "legalityBasis": "manufacturer-road-use-offer",
    "productionEvidence": "October 2013 manufacturer release records first UK customer delivery and 375-car run.",
    "acceleration100Seconds": 2.8,
    "acceleration200Seconds": 6.8,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "customer-limiter",
    "braking100To0M": 30.2,
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Exact test fuel grade undisclosed",
      "verification": "Final October 2013 manufacturer release in an explicitly labelled primary-document reprint; original media page unavailable",
      "source": "https://windingroad.com/articles/news/mclaren-delivers-first-p1-confirms-performance-specs/",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Final 2.8/6.8 s supersede earlier prototype bounds. Current manufacturer table confirms 916 PS, 900 Nm and 1490 kg DIN. Final-release 30.2 m differs from rounded current-table 30 m; rollout and test mass remain undisclosed. GTR data is excluded.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#vector-h",
    "sources": [
      "https://www.prnewswire.com/news-releases/mclaren-automotive-announces-performance-figures-for-the-mclaren-p1-193258031.html",
      "https://windingroad.com/articles/news/mclaren-delivers-first-p1-confirms-performance-specs/",
      "https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-p1"
    ]
  },
  "vesper-e": {
    "trim": "Automobili Pininfarina Battista homologated production configuration",
    "legalityBasis": "manufacturer-homologation",
    "legality": "Manufacturer reports production homologation and road-legal status; not a per-VIN or universal-registration assertion.",
    "jurisdiction": "Manufacturer production homologation and Italy road-legal claim",
    "productionEvidence": "2022 maker release confirms production and customer deliveries.",
    "acceleration100Seconds": 1.86,
    "acceleration200Seconds": 4.75,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "manufacturer-stock-claim",
    "braking100To0M": 31,
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Battery electric; starting charge undisclosed",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://www.automobili-pininfarina.com/media-hub/press-releases/new-battista-edizione-nino-farina-tribute-racing-legend-set-world-dynamic",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Production 2340 Nm replaces show-car 2300 Nm. Later maker confirmation supports 4.75 s to 200 after initial 4.75/4.79 inconsistency. Rollout is undisclosed. Mass/gearing/effective curve remain estimates.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#vesper-e",
    "sources": [
      "https://www.automobili-pininfarina.com/media-hub/press-releases/automobili-pininfarina-confirms-record-breaking-battista-performance-uae",
      "https://www.automobili-pininfarina.com/media-hub/press-releases/new-battista-edizione-nino-farina-tribute-racing-legend-set-world-dynamic"
    ]
  },
  "kestrel-918": {
    "trim": "Porsche 918 Spyder base configuration without Weissach",
    "legalityBasis": "manufacturer-homologation",
    "productionEvidence": "Manufacturer records 918 cars produced from 2013 until June 2015.",
    "acceleration100Seconds": 2.6,
    "acceleration200Seconds": 7.3,
    "accelerationKind": "manufacturer-claim",
    "topSpeedBasis": "manufacturer-stock-claim",
    "accelerationProtocol": {
      "timing": "undisclosed",
      "tyres": null,
      "surface": null,
      "fuel": "Exact test fuel grade undisclosed",
      "verification": "Manufacturer performance claim; raw records not supplied",
      "source": "https://newsroom.porsche.com/en/products/918-spyder-new-record-10749",
      "limitations": "Rollout, driver/test mass, atmospheric conditions and exact launch control are not disclosed. Numerical comparison remains diagnostic."
    },
    "notes": "Base 1675 kg differs from 1634 kg Weissach convention. Prototype and package results are separate. Exact test mass/rollout are not assumed. Hybrid control and effective torque are game estimates.",
    "legalityVerified": true,
    "productionStatus": "customer-production",
    "dossierPath": "assets/vehicle-reference-data/reference-dossiers.json#kestrel-918",
    "sources": [
      "https://newsroom.porsche.com/en/products/918-spyder-10713.html",
      "https://newsroom.porsche.com/en/press-kits/Porsche-Museum/Porsche-918-Spyder.html",
      "https://newsroom.porsche.com/en/products/porsche-918-spyder-manufaktory-end-of-production-11123.html",
      "https://newsroom.porsche.com/en/products/918-spyder-new-record-10749"
    ]
  }
};

const base = {
  propulsion: 'combustion', drivetrain: 'rwd', turbocharged: true, cylinders: 8,
  massKg: 1600, lengthM: 4.65, widthM: 1.98, heightM: 1.18, wheelbaseM: 2.7, trackM: 1.66,
  cogHeightM: 0.39, frontWeightFraction: 0.44, wheelRadiusM: 0.35,
  peakPowerW: 800000, peakTorqueNm: 1100, idleRpm: 850, redlineRpm: 8200,
  gearRatios: [3.05, 2.05, 1.5, 1.18, 0.98, 0.83, 0.7], finalDrive: 3.5,
  dragAreaM2: 0.66, downforceAreaM2: 0.8, fuelCapacityL: 80, batteryCapacityKwh: 0,
  stockTopSpeedMps: 400 / 3.6, boostedEnvelopeMps: 485 / 3.6,
  springRateNPerM: 54000, dampingNsPerM: 4800, suspensionTravelM: 0.17,
  tyreGrip: 1.33, corneringStiffnessNPerRad: 115000, maxBrakeForceN: 24500, maxSteerRad: 0.52,
  sourcedParameters: [],
} satisfies Partial<VehicleDefinition>;
function car(config: Partial<VehicleDefinition> & Pick<VehicleDefinition, 'id' | 'name' | 'description' | 'baseColor' | 'silhouette' | 'reference'>): VehicleDefinition {
  const evidence = referenceProfiles[config.id];
  if (!evidence) throw new Error('Missing reference research for ' + config.id);
  const reference = { ...config.reference, ...evidence, sources: [...new Set([...config.reference.sources, ...(evidence.sources ?? []), evidence.accelerationProtocol!.source])] };
  return Object.freeze({ ...base, ...config, reference });
}

/** All entries are immediately selectable. These are original designs; no manufacturer branding assets are used. */
export const VEHICLES: readonly VehicleDefinition[] = [
  car({ id: 'atlas-v16', name: 'Atlas V16', description: 'A planted all-wheel-drive grand tourer with a long, sculpted tail.',
    baseColor: '#183b56', silhouette: 'tourer', cylinders: 16, drivetrain: 'awd', massKg: 1995,
    lengthM: 4.98, widthM: 2.02, heightM: 1.22, wheelbaseM: 2.71, peakPowerW: 1176000,
    peakTorqueNm: 1600, redlineRpm: 7100, finalDrive: 2.9, dragAreaM2: 0.74,
    fuelCapacityL: 100, stockTopSpeedMps: 440 / 3.6, boostedEnvelopeMps: 520 / 3.6,
    maxBrakeForceN: 30000, reference: source('Bugatti Chiron Super Sport', 2021,
      ['https://newsroom.bugatti.com/en/press-releases/the-bugatti-chiron-super-sport-the-quintessence-of-luxury-and-speed'],
      { claimedTopSpeedKmh: 440, customerLimiterKmh: 440, notes: '1176 kW / 1600 PS manufacturer claim. The 300+ record configuration is not used as this customer trim.' }),
    sourcedParameters: ['massKg', 'peakPowerW', 'peakTorqueNm', 'fuelCapacityL', 'stockTopSpeedMps'],
  }),
  car({ id: 'northstar-rs', name: 'Northstar RS', description: 'Lightweight rear-drive precision, a compact cabin and pronounced aero shoulders.',
    baseColor: '#df6737', silhouette: 'sculpted', massKg: 1395, peakPowerW: 865000, peakTorqueNm: 1280,
    lengthM: 4.61, widthM: 2.0, heightM: 1.12, tyreGrip: 1.4, downforceAreaM2: 1.6, fuelCapacityL: 82,
    stockTopSpeedMps: 430 / 3.6, boostedEnvelopeMps: 510 / 3.6,
    reference: source('Koenigsegg Agera RS, base petrol powertrain', 2015,
      ['https://www.koenigsegg.com/model/agera-rs', 'https://www.koenigsegg.com/technical-specifications-agera-rs'],
      { legalityVerified: true, jurisdiction: 'Worldwide manufacturer homologation claim', legality: 'Manufacturer explicitly states road legality and worldwide homologation; 25 customer cars produced 2015–2018.',
        measuredTopSpeedKmh: 446.97, notes: '446.97 km/h is the manufacturer-reported bidirectional record of a customer record car; its exact option configuration is not resolved by the current model page and is not assumed equivalent to the 865 kW base modeled here. Configured 430 km/h envelope is an estimate. Source specification page has inconsistent performance section; acceleration targets remain unverified.' }),
    sourcedParameters: ['massKg', 'peakPowerW', 'peakTorqueNm'],
  }),
  car({ id: 'boreal-absolut', name: 'Boreal X', description: 'A narrow teardrop canopy, low-drag tail and high-revving twin-turbo powertrain.',
    baseColor: '#d9e1df', silhouette: 'canopy', massKg: 1390, lengthM: 4.845, widthM: 2.03,
    heightM: 1.21, peakPowerW: 954500, peakTorqueNm: 1500, redlineRpm: 8500,
    gearRatios: [3.0, 2.25, 1.75, 1.4, 1.15, 0.98, 0.86, 0.75, 0.66],
    dragAreaM2: 0.52264, downforceAreaM2: 0.14, fuelCapacityL: 72,
    stockTopSpeedMps: 440 / 3.6, boostedEnvelopeMps: 530 / 3.6,
    reference: source('Koenigsegg Jesko Absolut, gasoline configuration', 2020,
      ['https://www.koenigsegg.com/model/jesko-absolut', 'https://www.koenigsegg.com/technical-specifications-jesko-absolut'],
      { notes: '1280 hp gasoline / 1600 hp E85 are distinct configurations. No theoretical top speed is treated as a measured record. The game stock envelope of 440 km/h is an explicit estimate pending calibration, not a published Jesko maximum.' }),
    sourcedParameters: ['massKg', 'lengthM', 'widthM', 'heightM', 'wheelbaseM', 'peakPowerW', 'redlineRpm', 'dragAreaM2', 'fuelCapacityL'],
  }),
  car({ id: 'meridian-h', name: 'Meridian H', description: 'Smooth direct-drive hybrid torque and a sweeping luxury body.',
    baseColor: '#6558a6', silhouette: 'tourer', propulsion: 'hybrid', massKg: 1590,
    peakPowerW: 1110000, peakTorqueNm: 2000, batteryCapacityKwh: 4.5,
    gearRatios: [1], finalDrive: 2.4, fuelCapacityL: 82,
    stockTopSpeedMps: 410 / 3.6, boostedEnvelopeMps: 495 / 3.6,
    reference: source('Koenigsegg Regera', 2016,
      ['https://www.koenigsegg.com/model/regera', 'https://www.koenigsegg.com/technical-specifications-regera'],
      { notes: 'Manufacturer confirms 80 produced, direct drive, 4.5 kWh battery and combined output over 1.11 MW on E85. Game torque curve and hybrid energy split are estimates; no verified acceleration or top-speed target yet.' }),
    sourcedParameters: ['massKg', 'batteryCapacityKwh', 'fuelCapacityL'],
  }),
  car({ id: 'aurora-e', name: 'Aurora E', description: 'Four-motor electric traction with a low battery spine and sharp light signatures.',
    baseColor: '#14b7b1', silhouette: 'wedge', propulsion: 'electric', cylinders: 0, turbocharged: false,
    drivetrain: 'awd', massKg: 2300, lengthM: 4.75, widthM: 1.99, heightM: 1.21,
    peakPowerW: 1408000, peakTorqueNm: 2340, idleRpm: 0, redlineRpm: 18000,
    // Estimated aggregate ratio matching published wheel torque at estimated 95% efficiency.
    gearRatios: [1], finalDrive: 13430 / (2340 * 0.95), dragAreaM2: 0.68, fuelCapacityL: 0,
    // Estimated effective curve; not a manufacturer motor map.
    torqueCurve: [{ normalizedRpm: 0, torqueRatio: 1 }, { normalizedRpm: 0.18, torqueRatio: 1 },
      { normalizedRpm: 0.32, torqueRatio: 0.72 }, { normalizedRpm: 0.5, torqueRatio: 0.56 },
      { normalizedRpm: 0.65, torqueRatio: 0.43 }, { normalizedRpm: 0.82, torqueRatio: 0.4 },
      { normalizedRpm: 1, torqueRatio: 0.32 }],
    // Game capacity: the sourced reference is a 120 kWh pack, which at race pace gives about 62 km between
    // charging stops against 134 to 145 km for the petrol cars, so the car could not be raced. 260 kWh gives
    // about 134 km and the same number of stops as the field (tests/race-field-balance.test.ts).
    batteryCapacityKwh: 260, stockTopSpeedMps: 352 / 3.6, boostedEnvelopeMps: 475 / 3.6,
    tyreGrip: 1.4, maxBrakeForceN: 35500, springRateNPerM: 68000,
    reference: source('Rimac Nevera', 2022,
      ['https://www.rimac-automobili.com/nevera/', 'https://www.rimac-newsroom.com/press-releases/rimac-automobili/record-breaking-rimac-nevera-hits-412kph-to-become-world-s-fastest-production-ele', 'https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-completes-final-crash-test'],
      { measuredTopSpeedKmh: 412, claimedTopSpeedKmh: 412, customerLimiterKmh: 352,
        acceleration100Seconds: 1.81, accelerationKind: 'manufacturer-claim',
        notes: 'Regular customer delivery limiter is 352 km/h. Manufacturer supervised 412 km/h test is separate; 1.81 s claim includes manufacturer test conditions not yet reproduced. Nitro envelope is fictional. The reference 120 kWh pack is run as 260 kWh in the game so the car can race the stage.' }),
    sourcedParameters: ['massKg', 'peakPowerW', 'peakTorqueNm', 'stockTopSpeedMps'],
  }),
  car({ id: 'longbow-gt', name: 'Longbow GT', description: 'An elongated hybrid grand tourer with a central cockpit and flowing bodywork.',
    baseColor: '#b8b4a4', silhouette: 'longtail', propulsion: 'hybrid', massKg: 1597,
    lengthM: 5.14, widthM: 2.0, heightM: 1.13, wheelbaseM: 2.9, peakPowerW: 787000,
    peakTorqueNm: 1150, batteryCapacityKwh: 1.647, dragAreaM2: 0.52,
    stockTopSpeedMps: 403 / 3.6, boostedEnvelopeMps: 475 / 3.6,
    reference: source('McLaren Speedtail', 2020,
      ['https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-speedtail'],
      { claimedTopSpeedKmh: 403, acceleration100Seconds: 3, acceleration200Seconds: 6.6,
        accelerationKind: 'manufacturer-claim', notes: 'Manufacturer current spec table lists 1070 PS and 1597 kg DIN kerb mass. Article prose on same page contains older 1050 PS figures. Use spec table and retain discrepancy; jurisdiction-specific homologation evidence pending.' }),
    sourcedParameters: ['massKg', 'peakPowerW', 'peakTorqueNm', 'batteryCapacityKwh', 'stockTopSpeedMps'],
  }),
  car({ id: 'monarch-ss', name: 'Monarch SS', description: 'A broad-shouldered sixteen-cylinder coupe with classic grand-touring balance.',
    baseColor: '#dfc071', silhouette: 'sculpted', drivetrain: 'awd', cylinders: 16,
    massKg: 1838, lengthM: 4.5, heightM: 1.2, peakPowerW: 882000, peakTorqueNm: 1500,
    idleRpm: 800, redlineRpm: 6500, finalDrive: 2.8, dragAreaM2: 0.76, fuelCapacityL: 100,
    stockTopSpeedMps: 415 / 3.6, boostedEnvelopeMps: 490 / 3.6, maxBrakeForceN: 28000,
    reference: source('Bugatti Veyron 16.4 Super Sport, customer configuration', 2010,
      ['https://newsroom.bugatti.com/en/press-releases/bugatti-presents-veyron-16-4-super-sport-to-public'],
      { customerLimiterKmh: 415, measuredTopSpeedKmh: 431.072, claimedTopSpeedKmh: 415,
        notes: '415 km/h customer limiter is distinct from the 431.072 km/h record configuration. No unverified acceleration target assigned.' }),
    sourcedParameters: ['peakPowerW', 'peakTorqueNm', 'stockTopSpeedMps'],
  }),
  car({ id: 'vector-h', name: 'Vector H', description: 'An agile hybrid with a floating rear wing and compact driver-focused cockpit.',
    baseColor: '#f2ac25', silhouette: 'wedge', propulsion: 'hybrid', massKg: 1490,
    peakPowerW: 674000, peakTorqueNm: 900, batteryCapacityKwh: 4.7,
    stockTopSpeedMps: 350 / 3.6, boostedEnvelopeMps: 430 / 3.6, downforceAreaM2: 1.45,
    reference: source('McLaren P1', 2013,
      ['https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-p1', 'https://www.prnewswire.com/news-releases/mclaren-automotive-announces-performance-figures-for-the-mclaren-p1-193258031.html'],
      { claimedTopSpeedKmh: 350, customerLimiterKmh: 350,
        legalityVerified: true, jurisdiction: 'United States manufacturer commercial road-use announcement',
        legality: 'Manufacturer press release specifies US price and configuration for road and track use.',
        notes: 'Manufacturer 916 PS combined output. Less-than acceleration claims are bounds, not exact calibration numbers. PR Newswire source is a manufacturer-issued press release, not third-party analysis.' }),
    sourcedParameters: ['massKg', 'peakPowerW', 'peakTorqueNm', 'stockTopSpeedMps'],
  }),
  car({ id: 'vesper-e', name: 'Vesper E', description: 'An electric hyper-GT combining sculpted rear haunches and instant all-wheel torque.',
    baseColor: '#b62748', silhouette: 'sculpted', propulsion: 'electric', turbocharged: false,
    cylinders: 0, drivetrain: 'awd', massKg: 2200, peakPowerW: 1400000, peakTorqueNm: 2340,
    gearRatios: [1], finalDrive: 5.3, idleRpm: 0, redlineRpm: 18000, fuelCapacityL: 0,
    // Game capacity: the sourced reference is a 120 kWh pack (see the note above the Aurora E for the reason).
    batteryCapacityKwh: 260, stockTopSpeedMps: 350 / 3.6, boostedEnvelopeMps: 465 / 3.6,
    tyreGrip: 1.5, maxBrakeForceN: 34000, springRateNPerM: 65000,
    reference: source('Automobili Pininfarina Battista', 2022,
      ['https://www.automobili-pininfarina.com/battista', 'https://www.automobili-pininfarina.com/media-hub/press-releases/pininfarina-battista-worlds-first-pure-electric-luxury-hyper-gt-revealed'],
      { claimedTopSpeedKmh: 350, acceleration100Seconds: 1.86, accelerationKind: 'manufacturer-claim',
        legalityVerified: true, jurisdiction: 'Italy manufacturer road-legal claim', legality: 'Manufacturer explicitly describes the production Battista as road legal; current model page offers customer availability.',
        notes: 'Manufacturer specification: 120 kWh battery, four motors, 350 km/h. The game runs a 260 kWh pack so the car can race the stage; the 120 kWh reference figure is kept here. Exact test conditions and road certification documents still required for final dossier.' }),
    sourcedParameters: ['peakPowerW', 'peakTorqueNm', 'stockTopSpeedMps'],
  }),
  car({ id: 'kestrel-918', name: 'Kestrel H', description: 'A compact open-cockpit hybrid with light-footed all-wheel-drive composure.',
    baseColor: '#3c665a', silhouette: 'spider', propulsion: 'hybrid', turbocharged: false,
    drivetrain: 'awd', massKg: 1675, peakPowerW: 652000, peakTorqueNm: 1100,
    lengthM: 4.64, widthM: 1.94, heightM: 1.17, batteryCapacityKwh: 6.8, fuelCapacityL: 70,
    stockTopSpeedMps: 345 / 3.6, boostedEnvelopeMps: 425 / 3.6, redlineRpm: 9150, tyreGrip: 1.1,
    reference: source('Porsche 918 Spyder', 2015,
      ['https://newsroom.porsche.com/en/products/918-spyder-10713.html', 'https://newsroom.porsche.com/pdf/21392acf-a59b-431e-862e-025ce1c2e390?print='],
      { claimedTopSpeedKmh: 345, acceleration100Seconds: 2.6, accelerationKind: 'manufacturer-claim',
        legalityVerified: true, jurisdiction: 'Global manufacturer road homologation', legality: 'Porsche explicitly records global road homologation and series production.',
        notes: '652 kW system output is sourced. Hybrid control calibration and torque curve are game estimates, not a reproduction of Porsche control software.' }),
    sourcedParameters: ['peakPowerW', 'stockTopSpeedMps'],
  }),
];

import { CIVILIAN_VARIANTS } from './traffic-rigs';
const byId = new Map([...VEHICLES, ...NPC_VEHICLES,...RESPONSE_FLEET,...SERVICE_FLEET, ...CIVILIAN_VARIANTS].map(definition => [definition.id, definition]));
export function getVehicleDefinition(id: string): VehicleDefinition {
  const result = byId.get(id);
  if (!result) throw new Error(`Unknown vehicle definition: ${id}`);
  return result;
}
