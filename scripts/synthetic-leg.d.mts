import type {Buffer} from 'node:buffer';
type Description=typeof import('../tools/legs/birch.json');
export function syntheticLeg(spec:Description):Map<string,Buffer>;
export function writeSynthetic(spec:Description):void;
