import type { Plugin } from 'vite';
export const PAGES: Record<string, string>;
export interface HeadTag { tag: string; attrs: Record<string, string>; children?: string; injectTo: 'head' }
export function siteOrigin(value?: string): string | null;
export const LIVE_SITE: string;
export function buildOrigin(env?: Record<string, string | undefined>): string | null;
export function headTags(html: string, file: string, origin: string | null): HeadTag[];
export function robotsTxt(origin: string | null): string;
export function sitemapXml(origin: string): string;
export function siteMetadata(): Plugin;
