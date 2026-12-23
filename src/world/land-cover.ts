/**
 * What covers the land away from the road: its climate, its seasons and where its forest ends. The land's shader
 * (src/render/land-shader.ts) and the trees on it (src/render/hill-forest.ts) take these numbers from here.
 */
export {farClimate} from './climate';
export type LandLook='spring'|'summer'|'autumn'|'winter'|'christmas';
/** Height above the sea where forest gives way to alpine ground, by region. */
export const TREE_LINE_M={coast:1480,dry:2000,wet:1950,rockies:2180} as const;
