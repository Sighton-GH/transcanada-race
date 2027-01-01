import {describe,expect,it} from 'vitest';
import {DEVICE_ATTEMPTS,attemptOptions} from '../src/render/webgpu-device';

describe('WebGPU device attempts',()=>{
 it('asks for the diagnostics timestamp queries first, then without them',()=>{
  expect(DEVICE_ATTEMPTS.map(attempt=>attempt.timestampQueries)).toEqual([true,false]);
 });
 it('keeps a second attempt, so a device that refuses timestamp queries still gets WebGPU',()=>{
  expect(DEVICE_ATTEMPTS).toHaveLength(2);
  expect(DEVICE_ATTEMPTS.at(-1)).toEqual({timestampQueries:false});
 });
 it('requires the feature only where it is asked for',()=>{
  expect(attemptOptions(DEVICE_ATTEMPTS[0]!)).toEqual({deviceDescriptor:{requiredFeatures:['timestamp-query']}});
  expect(attemptOptions(DEVICE_ATTEMPTS[1]!)).toEqual({});
  expect('deviceDescriptor' in attemptOptions(DEVICE_ATTEMPTS[1]!)).toBe(false);
 });
});
