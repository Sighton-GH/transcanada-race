import './ui/style.css';
import './ui/touch.css';
import {TransCanadaGame} from './app/game';
const game=new TransCanadaGame();
void game.initialize().catch(error=>{console.error(error);game.ui.error(error instanceof Error?error.message:String(error));});
if(import.meta.hot)import.meta.hot.dispose(()=>void game.dispose());
