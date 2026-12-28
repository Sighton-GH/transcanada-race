import {it,expect} from 'vitest'
import {airSeason,wakeScale} from '../src/render/weather'
it('increases truck spray',()=>expect(wakeScale(1)).toBeGreaterThan(wakeScale(.69)))
it('reserves insects for dark summers',()=>{expect(airSeason('winter',1)).toBe(0);expect(airSeason('summer',1)).toBe(2)})
import {sprayCars} from '../src/render/weather'
import {Vector3} from '@babylonjs/core/Maths/math.vector'
it('leaves space for the player gravel wake behind the camera',()=>{
 const zero=Vector3.Zero(),car={player:true,x:0,y:0,z:-2,fx:0,fy:0,fz:1,speed:18}
 expect(sprayCars({origin:zero,velocity:zero,ground:zero,groundUp:Vector3.Up(),light:[1,1,1],view:Vector3.Forward(),dust:true,wetness:0,spray:[car]},zero,1)).toHaveLength(1)
})
import {lampAir} from '../src/render/weather'
it('requires a light for swarms but not for leaves',()=>{
 expect([lampAir(2,false),lampAir(2,true),lampAir(1,false)]).toEqual([0,2,1])
})
import {shoulderContact} from '../src/render/weather'
it('throws dust only from the grounded shoulder tyre',()=>{
 expect(shoulderContact(3,.8,-3.5,3.5,true,true)).toBe(2)
 expect(shoulderContact(-3,.8,-3.5,3.5,true,true)).toBe(1)
 expect(shoulderContact(3,.8,-3.5,3.5,true,false)).toBe(0)
})
