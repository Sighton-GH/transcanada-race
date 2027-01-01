/** A request for a WebGPU device: whether it asks for timestamp queries. */
export interface DeviceAttempt{readonly timestampQueries:boolean}
/**
 * The device requests to make, in order. Timestamp queries feed the diagnostics recorder alone
 * (diagnostics/recorder.ts), and a browser that offers WebGPU need not offer them: Firefox offers WebGPU without
 * timestamp-query. So they are asked for first, and a device that refuses them is asked again without them rather than
 * losing WebGPU for a feature the drive never uses.
 */
export const DEVICE_ATTEMPTS:readonly DeviceAttempt[]=Object.freeze([{timestampQueries:true},{timestampQueries:false}]);
/** What an attempt adds to the engine's options: the feature list, only where timestamp queries are asked for. */
export function attemptOptions(attempt:DeviceAttempt):{deviceDescriptor?:{requiredFeatures:'timestamp-query'[]}}{
 return attempt.timestampQueries?{deviceDescriptor:{requiredFeatures:['timestamp-query']}}:{};
}
