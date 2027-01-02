// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TransCanadaGame } from '../src/app/game';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldRoute } from '../src/world/route';
import { geodesicDistance } from '../src/world/geodesy';
const mocks=vi.hoisted(()=>({load:vi.fn(),renderer:vi.fn()}));
vi.mock('../src/world/load-world',async(importOriginal)=>({...await importOriginal<typeof import('../src/world/load-world')>(),loadWorld:mocks.load}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.renderer}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{dispose=vi.fn(async()=>undefined);updateSettings=vi.fn();}}));
const fixture=()=>{const origin={lat:49.3,lon:-123.2,height:5},end={...origin,lat:49.303};return {route:new WorldRoute({schemaVersion:1,id:'startup-fixture',title:'Startup fixture',fullRouteComplete:false,elevationStatus:'fixture',sourceIds:['fixture'],origin,points:[{...origin,chainage:0,width:8,sourceId:'fixture'},{...end,chainage:geodesicDistance(origin,end),width:8,sourceId:'fixture'}]}),manifest:{},terrain:{waterLevelLocal:-100}};};
const pending=<T,>()=>{let complete:(value:T)=>void=()=>undefined,fail:(reason:unknown)=>void=()=>undefined;const promise=new Promise<T>((resolve,reject)=>{complete=resolve;fail=reject;});return {promise,complete,fail};};
const game=()=>{const instance=new TransCanadaGame();Reflect.set(instance,'handoffBuild',false);Reflect.set(instance,'openingPreview',false);Reflect.set(instance,'movingHandoff',false);Reflect.set(instance,'useStreamingPilot',false);return instance;};
beforeEach(()=>{document.body.innerHTML='<div id="app"></div>';localStorage.clear();vi.resetAllMocks();});
afterEach(()=>{vi.restoreAllMocks();document.body.innerHTML='';});
const rendererFixture=()=>({world:{road:null,terrain:null,solids:[]},dispose:vi.fn()});
it('does not create a renderer after initialization world loading was disposed',async()=>{
 const instance=game(),load=pending<ReturnType<typeof fixture>>();mocks.load.mockReturnValue(load.promise);mocks.renderer.mockRejectedValue(new Error('unexpected renderer startup'));
 const starting=instance.initialize();void starting.catch(()=>undefined);await vi.waitFor(()=>expect(mocks.load).toHaveBeenCalledOnce());await instance.dispose();load.complete(fixture());
 try{await expect(starting).resolves.toBeUndefined();expect(mocks.renderer).not.toHaveBeenCalled();}finally{await instance.dispose();}
});
it('releases a renderer that arrives after initialization was disposed without starting physics',async()=>{
 const instance=game(),renderer=rendererFixture(),create=pending<typeof renderer>();mocks.load.mockResolvedValue(fixture());mocks.renderer.mockReturnValue(create.promise);const physics=vi.spyOn(PhysicsWorld,'create').mockRejectedValue(new Error('unexpected physics startup'));
 const starting=instance.initialize();void starting.catch(()=>undefined);await vi.waitFor(()=>expect(mocks.renderer).toHaveBeenCalledOnce());await instance.dispose();create.complete(renderer);
 try{await expect(starting).resolves.toBeUndefined();expect(renderer.dispose).toHaveBeenCalledOnce();expect(physics).not.toHaveBeenCalled();}finally{await instance.dispose();}
});
it('releases late physics after the renderer was already retired and cannot restart the old frame loop',async()=>{
 const instance=game(),renderer=rendererFixture(),physics={dispose:vi.fn()},create=pending<PhysicsWorld>();mocks.load.mockResolvedValue(fixture());mocks.renderer.mockResolvedValue(renderer);const make=vi.spyOn(PhysicsWorld,'create').mockReturnValue(create.promise);
 const starting=instance.initialize();void starting.catch(()=>undefined);await vi.waitFor(()=>expect(make).toHaveBeenCalledOnce());await instance.dispose();create.complete(physics as unknown as PhysicsWorld);
 try{await expect(starting).resolves.toBeUndefined();expect(renderer.dispose).toHaveBeenCalledOnce();expect(physics.dispose).toHaveBeenCalledOnce();expect(Reflect.get(instance,'running')).toBe(false);expect(Reflect.get(instance,'ready')).toBe(false);}
 finally{await instance.dispose();}
});
it('ignores a cancelled startup rejection rather than using the old UI, but keeps genuine failures observable',async()=>{
 const instance=game(),load=pending<ReturnType<typeof fixture>>();mocks.load.mockReturnValue(load.promise);const create=pending<ReturnType<typeof rendererFixture>>();mocks.renderer.mockReturnValue(create.promise);
 const starting=instance.initialize();void starting.catch(()=>undefined);await vi.waitFor(()=>expect(mocks.load).toHaveBeenCalledOnce());load.complete(fixture());await vi.waitFor(()=>expect(mocks.renderer).toHaveBeenCalledOnce());const error=vi.spyOn(instance.ui,'error');
 await instance.dispose();instance.startFailed(new Error('retired startup'));expect(error).not.toHaveBeenCalled();create.fail(new Error('cancelled renderer creation'));await expect(starting).resolves.toBeUndefined();
 const live=game();mocks.load.mockRejectedValueOnce(new Error('real startup error'));
 try{await expect(live.initialize()).rejects.toThrow('real startup error');}finally{await live.dispose();}
});
