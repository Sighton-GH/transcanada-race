import {expect,it} from 'vitest';
import {ArrivalFrameGate} from '../src/ui/photo-options';

it('does not consume the pending live finish capture with a replay frame',()=>{
 const gate=new ArrivalFrameGate(),draw=()=>{};expect(gate.observe(false,false)).toBe(false);
 expect(gate.observe(true,false)).toBe(false); // finish may precede GPU submission
 expect(gate.observe(true,true)).toBe(false);expect(gate.capture(true,draw)).toBe(false);
 expect(gate.observe(true,false)).toBe(false);expect(gate.capture(false,draw)).toBe(true);
 expect(gate.capture(false,draw)).toBe(false);
});
it('does not clear or recreate the live certificate because of a replay status',()=>{
 const gate=new ArrivalFrameGate(),draw=()=>{};gate.observe(true,false);expect(gate.capture(false,draw)).toBe(true);
 expect(gate.observe(false,true)).toBe(false);expect(gate.capture(true,draw)).toBe(false);
 expect(gate.observe(true,false)).toBe(false);expect(gate.capture(false,draw)).toBe(false);
 expect(gate.observe(false,false)).toBe(true);expect(gate.observe(false,false)).toBe(false);
 expect(gate.observe(true,true)).toBe(false);expect(gate.capture(true,draw)).toBe(false);
 expect(gate.observe(true,false)).toBe(false);expect(gate.capture(false,draw)).toBe(true);
});

it('keeps a pending real finish retryable after a failed canvas capture',()=>{
 const gate=new ArrivalFrameGate();gate.observe(true,false);expect(()=>gate.capture(false,()=>{throw new Error('canvas busy');})).toThrow('canvas busy');let draws=0;const draw=()=>{draws++;};expect(gate.capture(true,draw)).toBe(false);expect(gate.capture(false,draw)).toBe(true);expect(gate.capture(false,draw)).toBe(false);expect(draws).toBe(1);
});
