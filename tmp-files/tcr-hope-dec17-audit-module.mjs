import {registerHooks} from 'node:module';
registerHooks({load(url,context,next){
 const result = next(url,context);
 if(url.endsWith('/scripts/check-requirements.mjs')&&url.includes('tcr-git-audit-fixture-')){
  const appended = '\nimport {appendFileSync} from "node:fs"; appendFileSync("/tmp/tcr-hope-dec17-audit-cli.log",JSON.stringify({url:import.meta.url,arg:pathToFileURL(resolve(process.argv[1])).href,exit:process.exitCode})+"\\n");';
  return {...result,source:Buffer.from(result.source).toString()+appended};
 }
 return result;
}});
