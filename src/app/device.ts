/** Browser and device features phones and tablets need, each behind feature detection. */
interface DeviceSignals {userAgent:string;maxTouchPoints:number;coarsePointer:boolean;}
function deviceSignals():DeviceSignals {
  const nav=typeof navigator==='undefined'?undefined:navigator;
  return {userAgent:nav?.userAgent??'',maxTouchPoints:nav?.maxTouchPoints??0,coarsePointer:typeof matchMedia==='function'&&!!matchMedia('(pointer: coarse)')?.matches};
}
/**
 * A phone or tablet: a mobile GPU, little memory and (usually) no keyboard. iPadOS reports a Mac
 * user agent, so a "Mac" with a multi-touch screen is an iPad. A touch-screen laptop is not mobile.
 */
export function isMobileDevice(signals:DeviceSignals=deviceSignals()):boolean {
  const {userAgent,maxTouchPoints,coarsePointer}=signals;
  if(/iPhone|iPad|iPod|Android/i.test(userAgent))return true;
  if(/Macintosh/.test(userAgent)&&maxTouchPoints>1)return true;
  return coarsePointer&&maxTouchPoints>0&&!/Windows|CrOS/.test(userAgent);
}
/** Start with the on-screen controls: the main pointer is a finger. */
export function startsWithTouch(signals:DeviceSignals=deviceSignals()):boolean {return signals.maxTouchPoints>0&&(signals.coarsePointer||isMobileDevice(signals));}

interface FullscreenDocument extends Document {webkitFullscreenElement?:Element|null;webkitExitFullscreen?:()=>Promise<void>|void;}
interface FullscreenElement extends HTMLElement {webkitRequestFullscreen?:()=>Promise<void>|void;}
/** The same fullscreen state for the toggle and its visible control, including WebKit's older API. */
export function fullscreenActive(doc:Document=document):boolean {const d=doc as FullscreenDocument;return !!(d.fullscreenElement??d.webkitFullscreenElement);}
/** Enter or leave full screen. 'unavailable' where the browser has no page full screen (iPhone Safari) or refused it. */
export async function toggleFullscreen(doc:Document=document):Promise<'entered'|'left'|'unavailable'> {
  const d=doc as FullscreenDocument,root=doc.documentElement as FullscreenElement;
  try{
    if(fullscreenActive(d)){
      if(typeof d.exitFullscreen==='function')await d.exitFullscreen();
      else if(typeof d.webkitExitFullscreen==='function')await d.webkitExitFullscreen();
      else return 'unavailable';
      return 'left';
    }
    if(typeof root.requestFullscreen==='function')await root.requestFullscreen({navigationUI:'hide'});
    else if(typeof root.webkitRequestFullscreen==='function')await root.webkitRequestFullscreen();
    else return 'unavailable';
    return 'entered';
  }catch{return 'unavailable';}
}

interface WakeLockHandle {released?:boolean;release():Promise<void>;addEventListener?(type:'release',listener:()=>void):void;}
/** Keeps the screen on while the car is moving (watch mode has no touches to do it). Silent where unsupported. */
export class DriveWakeLock {
  private handle:WakeLockHandle|null=null;private wanted=false;private asking=false;
  async set(on:boolean):Promise<void> {
    this.wanted=on;
    if(!on){const held=this.handle;this.handle=null;await held?.release().catch(()=>undefined);return;}
    const api=(navigator as Navigator&{wakeLock?:{request(type:'screen'):Promise<WakeLockHandle>}}).wakeLock;
    if(!api||this.handle||this.asking)return;
    this.asking=true;
    try{
      const handle=await api.request('screen');
      // Paused while the browser was answering: give it straight back.
      if(!this.wanted){await handle.release().catch(()=>undefined);return;}
      this.handle=handle;handle.addEventListener?.('release',()=>{if(this.handle===handle)this.handle=null;});
    }catch{/* low battery or not allowed: the drive goes on */}
    finally{this.asking=false;}
  }
}
