import {main} from './map-maker/cli.ts';
try {await main(process.argv.slice(2))}
catch(e){console.error('STOP '+e.message);process.exitCode=1}
