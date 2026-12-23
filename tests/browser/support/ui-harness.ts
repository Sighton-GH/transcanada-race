// The real GameUI and style sheet without the 3D world, so tests/browser/ui-layout.spec.ts can put
// every screen in every state quickly. Bundled in memory by that spec; never part of the game build.
import '../../../src/ui/style.css';
import { GameUI } from '../../../src/ui/interface';
import { defaultSettings } from '../../../src/app/settings';
import { RACE_SECTIONS } from '../../../src/race/legs';
import { createCampaign } from '../../../src/race/campaign';
import { WorldRoute, type WorldManifest } from '../../../src/world/route';
import { geodesicDistance } from '../../../src/world/geodesy';
import { VEHICLES, createVehicleState } from '../../../src/vehicles';

const actions: [string, string | undefined][] = [];
const ui = new GameUI((action, value) => { actions.push([action, value]); if (action === 'close') ui.closeModal(); });
const vehicle = createVehicleState(VEHICLES[0]!), settings = defaultSettings();
const origin = { lat: 49.3735, lon: -123.2725, height: 5 };
let chainage = 0;
const points = Array.from({ length: 160 }, (_, i) => {
  const at = (n: number) => ({ lat: origin.lat - n * .0003, lon: origin.lon + n * .0009 + Math.sin(n / 9) * .001, height: 5 });
  const point = at(i); if (i) chainage += geodesicDistance(at(i - 1), point);
  return { ...point, chainage, width: 8, sourceId: 'layout-fixture' };
});
const route = new WorldRoute({ schemaVersion: 1, id: 'layout-fixture', title: 'Layout fixture', fullRouteComplete: false, elevationStatus: 'fixture', sourceIds: ['fixture'], origin, points });
const manifest: WorldManifest = {
  schemaVersion: 1, id: 'layout-fixture', title: 'Layout fixture', fullRouteComplete: false, totalLength: route.length, coverage: 'Layout fixture only',
  route: { id: 'layout-fixture', url: '/world/fixture.json', sha256: 'fixture', bytes: 0, startChainage: 0, endChainage: route.length },
  attribution: ['Contains information licensed under the Open Government Licence – Canada.', 'National Road Network, Statistics Canada.'], knownLimitations: ['Some grades, bridges and tunnels are estimated.'],
};
const campaign = createCampaign({ carId: vehicle.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 44 });
Object.assign(vehicle.position, route.sample(4000));
let clock = 10_000;
const hud = (reverse = false) => ui.hudUpdate(vehicle, campaign, false, clock += 1000, reverse);
const harness = {
  ui, vehicle, campaign, settings, manifest, route, actions, hud,
  menu(saved = false) { ui.closeModal(); ui.setRace({ sections: RACE_SECTIONS }); ui.ready(route, manifest, 'WebGL 2'); ui.updateBindings(settings); ui.setContinue(saved); ui.setMode('menu'); },
  drive() {
    harness.menu(); ui.setMode('driving'); campaign.story.visible = false; campaign.status = 'racing';
    campaign.progressM = campaign.validatedProgressM = 4000; campaign.elapsedS = 754; vehicle.speedMps = 47; vehicle.gear = 4; vehicle.engineRpm = 5200;
    vehicle.fuelL *= .62; vehicle.nitro = 74; campaign.wallet!.credits = 1240; ui.stationHint = 'FUEL 18 KM · EXIT 17/18'; hud();
  },
};
declare global { interface Window { harness: typeof harness } }
window.harness = harness;
