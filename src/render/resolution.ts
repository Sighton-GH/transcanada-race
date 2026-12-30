/**
 * The resolution a player sets by hand: how many pixels the 3D picture is drawn with, whatever the graphics quality. Menus
 * and the driving display are the page's own and stay as sharp as the screen.
 *
 * It is kept as the lines of a picture that fills the whole screen (1080 for 1920 × 1080 on a 16:9 screen, 2580 × 1080 on a
 * 21:9 one), counted along the shorter side so that a turned phone keeps it. A game in a window that is smaller than the
 * screen is drawn with the same share of its pixels.
 */
export const RESOLUTION_LINES={min:360,max:4320} as const;
/** The sizes offered below the screen's own, by their usual names. */
const STEPS=[2160,1800,1440,1080,900,720,540] as const;
/** Fewer lines than this share of the screen's are not offered: no upscaling makes up for that. */
const LEAST_SHARE=.3;
/** The most lines offered on a phone or tablet: its screen has more than its graphics chip can fill. */
const MOBILE_LINES=1080;
export interface Size {width:number;height:number}
/** What a page can tell about the screen it is on, in CSS pixels. */
export interface ScreenHints {screenWidth:number;screenHeight:number;devicePixelRatio:number;outerWidth?:number;innerWidth?:number}
/** Zoom levels of the browsers built on Chromium. */
const ZOOMS=[.25,1/3,.5,2/3,.75,.8,.9,1.1,1.25,1.5,1.75,2,2.5,3,4,5];
/** Sides of real screens. A page only learns whole CSS pixels, so at 150% a screen of 2560 reads as 2561. */
const SIDES=[720,768,800,900,1024,1050,1080,1200,1280,1366,1440,1504,1536,1600,1680,1800,1824,1920,2000,2048,2160,2256,2304,2560,2736,2880,3000,3072,3200,3440,3456,3840,5120,5760,7680];
/**
 * The browser's own zoom, where the size of the screen does not follow it. In Chromium the zoom is part of devicePixelRatio,
 * while the screen and the outside of the window keep their size: the window's inside then counts more or fewer pixels than its outside.
 */
function pageZoom({devicePixelRatio:ratio,outerWidth=0,innerWidth=0}:ScreenHints):number{
 if(!(outerWidth>0&&innerWidth>0))return 1;
 for(const zoom of ZOOMS){
  // A frame about the window is a few pixels wide; a side panel is wider. Without the zoom the ratio has to be one a system sets: 100%, 125%, 150% …
  const system=ratio/zoom,quarters=system*4;
  if(Math.abs(outerWidth-innerWidth*zoom)<=20&&system>.95&&Math.abs(quarters-Math.round(quarters))<.06)return zoom;
 }
 return 1;
}
/** The screen in its own pixels, and how many of them a CSS pixel covers. */
export function screenPixels(hints:ScreenHints):Size&{ratio:number}{
 const ratio=hints.devicePixelRatio>0?hints.devicePixelRatio:1,scale=ratio/pageZoom({...hints,devicePixelRatio:ratio});
 const side=(css:number)=>{const px=css*scale;return SIDES.find(known=>Math.abs(known-px)<=scale/2+.01)??Math.round(px);};
 return {width:side(hints.screenWidth),height:side(hints.screenHeight),ratio};
}
const lines=(screen:Size)=>Math.min(screen.width,screen.height);
/** The whole screen drawn with that many lines. */
export function sizeAt(screen:Size,chosen:number):Size{
 const share=chosen/lines(screen);return {width:Math.round(screen.width*share),height:Math.round(screen.height*share)};
}
/** The sizes to choose from on this screen, the largest first, with `chosen` among them even if it was set on another screen. */
export function resolutionChoices(screen:Size,chosen=0,mobile=false):{lines:number;size:Size;native:boolean}[]{
 const native=lines(screen);if(!(native>0))return [];
 const offered=new Set([native,...STEPS.filter(step=>step<native&&step>=native*LEAST_SHARE)].filter(step=>!mobile||step<=MOBILE_LINES));
 if(chosen>0)offered.add(chosen);
 return [...offered].filter(step=>step>=RESOLUTION_LINES.min&&step<=RESOLUTION_LINES.max).sort((a,b)=>b-a).map(step=>({lines:step,size:sizeAt(screen,step),native:step===native}));
}
/**
 * The scale (quality.ts) that draws a chosen resolution. A scale of 1 is `maxRatio` device pixels to a CSS pixel at most, so on a
 * dense screen a chosen size can come out above 1. The last digit is rounded up: 1599.99 pixels would be cut to 1599.
 */
export function resolutionScale(screen:Size&{ratio:number},chosen:number,maxRatio:number):number{
 return Math.ceil(chosen/lines(screen)*screen.ratio/Math.min(screen.ratio,maxRatio)*1e6-1e-3)/1e6;
}
/** The screen this page is on; null outside a browser, or where it does not say. */
export function thisScreen():Size&{ratio:number}|null{
 if(typeof window==='undefined'||typeof screen==='undefined'||!(screen.width>0&&screen.height>0))return null;
 return screenPixels({screenWidth:screen.width,screenHeight:screen.height,devicePixelRatio:window.devicePixelRatio,outerWidth:window.outerWidth,innerWidth:window.innerWidth});
}
