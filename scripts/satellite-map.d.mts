export function check(): string[];
export function sectionOrigins(): Record<string, { lon: number; lat: number; height: number }>;
export function sourceSum(): string;
export function fileFetch(url: string): Promise<Response>;
