import {main} from './map-maker/cli.ts';
import {execFileSync} from 'node:child_process'
try {
 const args=process.argv.slice(2)
 if(args[0]==='check' && !args.includes('--map') && !args.includes('--fixture') && !args.includes('--json'))
  execFileSync(process.execPath,['scripts/minimap.mjs',...args],{stdio:'inherit'})
 else await main(args)
}
catch(e){
 const note={level:'stop',where:'map',what:e.message,why:'Check the file path, units and map format'}
 if(process.argv.includes('--json'))console.log(JSON.stringify({notes:[note],counts:{given:0,stop:1,default:0,made:0}}))
 else console.error('STOP',note.what,note.why)
 process.exitCode=1
}
