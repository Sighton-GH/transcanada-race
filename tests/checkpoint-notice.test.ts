import { describe, expect, it } from 'vitest';
import { CheckpointNotice } from '../src/app/checkpoint-notice';

describe('the first checkpoint of a drive', () => {
  it('says the drive was saved, and where', () => {
    expect(new CheckpointNotice().saved(10_000)).toBe('Drive saved at km 10');
  });
  it('says nothing at the checkpoints after it', () => {
    const notice = new CheckpointNotice();
    expect(notice.saved(10_000)).toBe('Drive saved at km 10');
    expect(notice.saved(20_000)).toBeNull();
    expect(notice.saved(30_000)).toBeNull();
  });
  it('says it again on a new drive', () => {
    const notice = new CheckpointNotice();
    notice.saved(10_000);
    notice.reset();
    expect(notice.saved(10_000)).toBe('Drive saved at km 10');
  });
  it('rounds the kilometre the way the rest of the game does', () => {
    expect(new CheckpointNotice().saved(10_600)).toBe('Drive saved at km 11');
  });
  it('still says the drive was saved when the distance is not a number', () => {
    expect(new CheckpointNotice().saved(Number.NaN)).toBe('Drive saved');
    expect(new CheckpointNotice().saved(-1)).toBe('Drive saved');
  });
});
