/** Browser pieces the winter release check uses, also implemented by its state-machine fixture. */
interface WinterCheckPage {
  getByRole(role: string, options: { name: RegExp }): { click(): Promise<unknown> };
  locator(selector: string): { click(): Promise<unknown>; textContent(): Promise<string | null> };
  keyboard: { press(key: string): Promise<unknown> };
  waitForTimeout(ms: number): Promise<unknown>;
  evaluate(fn: () => unknown): Promise<unknown>;
}
export default function checkWinter(context: {
  page: WinterCheckPage;
  t(): Promise<{ mode: string; paused: boolean; autopilot: boolean; speedMps: number }>;
  say(...args: unknown[]): void;
  until(fn: () => Promise<boolean>): Promise<unknown>;
  goOn(): Promise<unknown>;
  driving(): Promise<unknown>;
  shot(name: string): Promise<unknown>;
}): Promise<void>;
