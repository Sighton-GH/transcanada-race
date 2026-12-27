import {it,expect} from 'vitest';
import {panelWarning} from '../src/render/instrument-panel';
import {styleFor} from '../src/render/cabin-style';
import {createVehicleState} from '../src/vehicles';
import {puncture} from '../src/vehicles/puncture';
it('selects four layouts and prioritises overheating over tyre pressure',()=>{
 expect(new Set(['atlas-v16','aurora-e','longbow-gt','meridian-h'].map(styleFor)).size).toBe(4);
 const v=createVehicleState('atlas-v16');
 puncture(v.damage,'rearLeft');
 expect(panelWarning(v,60)).toBe('TYRE');
 v.temperatureC=125;
 expect(panelWarning(v,60)).toBe('HOT');
});
