import './ui/style.css';
import './ui/touch.css';
import {TransCanadaGame} from './app/game';
const game=new TransCanadaGame();
void game.initialize().catch(error=>{console.error(error);game.ui.error(error instanceof Error?error.message:String(error));});
if(import.meta.hot)import.meta.hot.dispose(()=>void game.dispose());
// ?diagnostics=speed shows where each frame's time goes (src/ui/speed-readout.ts).
if(new URLSearchParams(location.search).get('diagnostics')==='speed')void import('./ui/speed-readout').then(({showSpeedReadout})=>
 showSpeedReadout(()=>(window as unknown as {__tcr?:{diagnostics():import('./ui/speed-readout').SpeedDiagnostics}}).__tcr?.diagnostics(),()=>game.settings.targetFps));
