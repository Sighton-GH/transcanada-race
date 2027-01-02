import { describe, expect, it } from 'vitest';
import { mapZoomWords } from '../src/ui/minimap';

// The corner map takes a click on a computer and a tap on a phone, and only a keyboard has M.
describe('the corner map\'s words', () => {
  it('names the key and the click on a computer', () => {
    const words = mapZoomWords(false);
    expect(words.label).toBe('Map around your car: roads, towns and the race road. Click or press M to change the zoom.');
    expect(words.title).toBe('Click or press M to change the map zoom');
  });
  it('names a tap, and no key, on a touch screen', () => {
    const words = mapZoomWords(true);
    expect(words.label).toBe('Map around your car: roads, towns and the race road. Tap it to change the zoom.');
    expect(words.label).not.toMatch(/press M|Click/);
    expect(words.title).toBe('Tap to change the map zoom');
  });
});
