import {build} from "./build.ts"
import {choices} from "./trials.ts"
import {madeUp,cases} from "./made-up.ts"
import {importMap} from "./import-cli.ts"
import {readMap} from './read-map.ts'
import {checkMap} from './check-map.ts'
export async function main(args:string[]){
 const flag=(name:string)=>args.includes('--'+name)?args[args.indexOf('--'+name)+1]:undefined
 if(args[0]?.startsWith("import-"))return importMap(args[0],flag)
 if(args[0]==="compare"){
 const rows=cases.map(name=>{try{const m=madeUp(name);if(checkMap(m).counts.stop)return {name,status:"input stopped"};return {name,status:build(m,choices(flag("try")),args)}}catch(e){process.exitCode=1;return {name,status:String(e)}}});console.table(rows);return
 }
 const m=flag('fixture')?madeUp(flag('fixture')):readMap(flag('map')??'.'),result=checkMap(m,choices(flag('try')).coverage)
 if(args.includes('--json'))console.log(JSON.stringify(result))
 else {for(const n of result.notes)console.log(n.level.toUpperCase(),n.where,n.what,n.why);console.table(result.counts)}
 if(result.counts.stop)process.exitCode=1
 else if(args[0]==='build')build(m,choices(flag('try')),args)
}
