import {describe,expect,it} from 'vitest';
import {ownsAuditTile} from '../scripts/map-mesh';

describe('map audit section ownership',()=>{
  const join=364129.48; // Synthetic intervals at the approximate Cache Creek join.
  const before={startM:171274.73,endM:join}, after={startM:join,endM:448378.52};
  const incoming=[join,366335.42] as const, outgoing=[362685.49,join] as const;
  it('does not attribute a touching neighbour to this section',()=>{
    expect(ownsAuditTile(incoming,before)).toBe(false);
    expect(ownsAuditTile(outgoing,after)).toBe(false);
  });
  it('retains both genuine tiles at the shared endpoint, one per section',()=>{
    expect(ownsAuditTile(incoming,after)).toBe(true);
    expect(ownsAuditTile(outgoing,before)).toBe(true);
  });
  it('does not treat a zero-length or reversed tile as owned',()=>{
    expect(ownsAuditTile([join+10,join+10],after)).toBe(false);
    expect(ownsAuditTile([join+11,join+10],after)).toBe(false);
  });
  it('does not discard an interior or first/last tile',()=>{
    expect(ownsAuditTile([before.startM,before.startM+10],before)).toBe(true);
    expect(ownsAuditTile([join+3000,join+4000],after)).toBe(true);
    expect(ownsAuditTile([after.endM-10,after.endM],after)).toBe(true);
  });
});
