import { describe, expect, it } from 'vitest';
import { DAMAGE_NOTICE_AT, DriveNotices, LOW_ENERGY_FRACTION, damageNotice, lowEnergyNotice } from '../src/app/drive-hints';

const full = { electric: false, hint: 'FUEL 12 KM · PETRO-CANADA', costText: 'About $118 to fill', touch: false, serviceKey: 'F' };
const dmg = { touch: false, repairKey: 'G', serviceKey: 'F' };

describe('the low-fuel notice', () => {
  it('names the next stop, the price and the truck', () => {
    expect(lowEnergyNotice(full)).toBe('Fuel is low. Next stop: FUEL 12 KM · PETRO-CANADA. About $118 to fill at a stop. Press F for the support truck, which costs more.');
  });
  it('says the price is what a stop charges, and that the truck costs more', () => {
    expect(lowEnergyNotice(full)).toContain('to fill at a stop');
    expect(lowEnergyNotice(full)).toContain('which costs more');
    // With no price to compare against, the truck makes no claim about what it costs.
    expect(lowEnergyNotice({ ...full, costText: null })).not.toContain('costs more');
  });
  it('does not call the stop you are standing at the next stop', () => {
    const here = lowEnergyNotice({ ...full, hint: 'FUEL HERE · PETRO-CANADA' });
    expect(here).toContain('There is a stop here.');
    expect(here).not.toContain('Next stop');
  });
  it('says charge, and the charging truck, for an electric car', () => {
    expect(lowEnergyNotice({ ...full, electric: true })).toContain('Charge is low.');
    expect(lowEnergyNotice({ ...full, electric: true })).toContain('charging truck');
  });
  it('names the on-screen button on a touch screen, and the sheet it is in', () => {
    expect(lowEnergyNotice({ ...full, touch: true })).toBe('Fuel is low. Next stop: FUEL 12 KM · PETRO-CANADA. About $118 to fill at a stop. Tap Support truck under More, which costs more.');
    expect(lowEnergyNotice({ ...full, touch: true, electric: true })).toBe('Charge is low. Next stop: FUEL 12 KM · PETRO-CANADA. About $118 to fill at a stop. Tap Support truck under More, which costs more.');
  });
  it('leaves out a stop or a price it does not have', () => {
    expect(lowEnergyNotice({ ...full, hint: null, costText: null })).toBe('Fuel is low. Press F for the support truck.');
  });
});

describe('the worn-parts notice', () => {
  it('names the keys on a keyboard and the buttons on a touch screen', () => {
    expect(damageNotice(dmg)).toContain('press G');
    expect(damageNotice(dmg)).toContain('press F for the support truck');
    expect(damageNotice({...dmg,touch:true})).toBe('Parts wear as you drive. Stop and tap Repair under More, or call Support truck.');
  });
});

describe('saying each of them once', () => {
  const low = { ...full, fraction: LOW_ENERGY_FRACTION - 0.01 };
  it('says the low-fuel notice at the threshold and not again', () => {
    const notices = new DriveNotices();
    expect(notices.energy(low)).toContain('Fuel is low');
    expect(notices.energy(low)).toBeNull();
  });
  it('holds it back while there is plenty left', () => {
    const notices = new DriveNotices();
    expect(notices.energy({ ...full, fraction: 0.9 })).toBeNull();
    expect(notices.energy(low)).toContain('Fuel is low');
  });
  it('says the worn-parts notice at the threshold and not again', () => {
    const notices = new DriveNotices();
    expect(notices.damage(DAMAGE_NOTICE_AT, dmg)).toContain('Parts wear as you drive');
    expect(notices.damage(0.9, dmg)).toBeNull();
  });
  it('holds it back while the car is sound', () => {
    const notices = new DriveNotices();
    expect(notices.damage(0.1, dmg)).toBeNull();
  });
  it('says both again on a new drive', () => {
    const notices = new DriveNotices();
    notices.energy(low);
    notices.damage(0.8, dmg);
    notices.reset();
    expect(notices.energy(low)).toContain('Fuel is low');
    expect(notices.damage(0.8, dmg)).toContain('Parts wear as you drive');
  });
  it('ignores a share that is not a number', () => {
    const notices = new DriveNotices();
    expect(notices.energy({ ...full, fraction: Number.NaN })).toBeNull();
    expect(notices.damage(Number.NaN, dmg)).toBeNull();
  });
});

describe('rebound keys', () => {
  it('names the keys the player actually bound', () => {
    expect(lowEnergyNotice({ ...full, serviceKey: 'H' })).toContain('Press H for the support truck,');
    expect(damageNotice({ touch: false, repairKey: 'J', serviceKey: 'H' })).toBe('Parts wear as you drive. Stop and press J to repair them, or press H for the support truck.');
  });
});
