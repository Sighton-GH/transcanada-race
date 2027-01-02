// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { armBootGuard } from '../src/boot-guard';

const bootScreen = () => {
  document.body.innerHTML = '<div id="app"><div class="boot"><h1 class="brand">TransCanada <b>Race</b></h1>' +
    '<p>A free 3D racing game on the Trans-Canada Highway.</p><p>Preparing your drive…</p>' +
    '<p><a href="/about">About the game</a></p></div></div>';
};

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe('boot guard', () => {
  it('says the game did not start and offers a reload when the bundle never takes the page over', () => {
    vi.useFakeTimers();
    bootScreen();
    const reload = vi.fn();
    armBootGuard(document, 15_000, reload);
    vi.advanceTimersByTime(14_999);
    expect(document.body.textContent).toContain('Preparing your drive');
    vi.advanceTimersByTime(1);
    expect(document.body.textContent).toContain('The game did not start. Check your connection, or open the game in a current browser.');
    expect(document.body.textContent).not.toContain('Preparing your drive');
    const button = document.querySelector<HTMLButtonElement>('#app .boot button')!;
    // The error dialog's own button is Retry; one action keeps one name.
    expect(button.textContent).toBe('Retry');
    button.click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays quiet when the game has replaced the boot screen', () => {
    vi.useFakeTimers();
    bootScreen();
    const reload = vi.fn();
    armBootGuard(document, 15_000, reload);
    document.querySelector('#app')!.innerHTML = '<div id="loading">Building road surfaces…</div>';
    vi.advanceTimersByTime(60_000);
    expect(document.body.textContent).not.toContain('The game did not start');
    expect(reload).not.toHaveBeenCalled();
  });

  it('does nothing on a page that has no boot screen', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="app"><div id="loading">Loading…</div></div>';
    const disarm = armBootGuard(document, 15_000, vi.fn());
    vi.advanceTimersByTime(60_000);
    expect(document.body.textContent).toBe('Loading…');
    expect(() => disarm()).not.toThrow();
  });
});
