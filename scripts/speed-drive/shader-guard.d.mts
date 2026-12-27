export function shaderGuard(): {
  record(kind: string, detail: unknown): void;
  verify(frames: number, seconds: number, requested: number): void;
};
