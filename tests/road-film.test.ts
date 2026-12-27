import {expect,it} from 'vitest';
import {createVehicleState,VEHICLES,validateVehicleState} from '../src/vehicles';
import {collectFilm} from '../src/vehicles/road-film';
import {restoreDamage} from '../src/vehicles/damage';
it('keeps grime through JSON and cleans on repair',()=>{
 const s=createVehicleState(VEHICLES[0]!);
 expect(validateVehicleState(s)).toBe(true);
 const env={precipitation:{kind:'snow',wetness:1,intensity:1},ambientTemperatureC:-4};
 s.temperatureC=90;
 for(let i=0;i<90;i++)collectFilm(s,env,0,1);
 expect(s.film!.snow).toBe(1);expect(s.film!.bonnet).toBeLessThan(.2);
 s.speedMps=30;for(let i=0;i<100;i++)collectFilm(s,env,30,1);
 expect(s.film!.snow).toBeLessThan(.01);
 const copy=JSON.parse(JSON.stringify(s));
 expect(validateVehicleState(copy)).toBe(true);expect(copy.film.dirt).toBeGreaterThan(0);
 restoreDamage(copy);expect(copy.film).toBeUndefined();
});
