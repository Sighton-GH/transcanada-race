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
  private handle:WakeLockHandle|null=null;private wanted=false;private asking=false;private returning=false;
  private adopt(handle:WakeLockHandle){this.handle=handle;handle.addEventListener?.('release',()=>{if(this.handle===handle)this.handle=null;});}
  private async returnHandle(handle:WakeLockHandle,alreadyAdopted:boolean):Promise<boolean>{
    this.returning=true;
    try{await handle.release();return true;}catch{
      if(handle.released===true)return true;
      // Restore the unresolved lease before clearing the transition guard, so even a simultaneous
      // resume microtask cannot request a second lock while the first may still be held.
      if(alreadyAdopted)this.handle=handle;else this.adopt(handle);
      return false;
    }finally{this.returning=false;}
  }
  async set(on:boolean):Promise<void> {
    this.wanted=on;
    if(!on){
      const held=this.handle;this.handle=null;if(!held)return;
      const released=await this.returnHandle(held,true);
      // Keep a lease whose release failed so disposal can retry it, instead of requesting a second one.
      if(!released)return;
      if(this.wanted)void this.set(true);
      return;
    }
    const api=(navigator as Navigator&{wakeLock?:{request(type:'screen'):Promise<WakeLockHandle>}}).wakeLock;
    if(!api||this.handle||this.asking||this.returning)return;
    this.asking=true;let returned=false;
    try{
      const handle=await api.request('screen');
      // Paused while the browser was answering: give it straight back.
      if(!this.wanted){returned=await this.returnHandle(handle,false);return;}
      this.adopt(handle);
    }catch{/* low battery or not allowed: the drive goes on */}
    finally{
      this.asking=false;
      // Resuming while that late grant was being returned could not start another request then.
      // Retry only after a successful release, never in a loop after request denial.
      if(returned&&this.wanted&&!this.handle)void this.set(true);
    }
  }
}
