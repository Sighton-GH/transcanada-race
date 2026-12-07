import {readFile,access} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const registry=JSON.parse(await readFile('docs/requirements.json','utf8'));
const issues=JSON.parse(await readFile('docs/issues.json','utf8'));
const rows=registry.requirements,errors=[],seen=new Set(),sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
for(const prefix of ['D','G'])for(let n=1;n<=(prefix==='D'?44:32);n++){const id=prefix+String(n).padStart(2,'0');if(!rows.some(r=>r.id===id))errors.push('Missing '+id);}
for(const r of rows){if(seen.has(r.id))errors.push('Duplicate '+r.id);seen.add(r.id);if(!['PASS','FAIL','BLOCKED','NOT RUN'].includes(r.status))errors.push('Invalid status '+r.id);if(!r.requirement||!Array.isArray(r.evidence)||!Array.isArray(r.tests)||!Array.isArray(r.implementation))errors.push('Malformed '+r.id);
  if(r.status==='PASS'){if(!r.evidence.length||!r.tests.length||!r.implementation.length)errors.push('Missing PASS evidence '+r.id);if(r.lastVerifiedSha!==sha)errors.push('Stale PASS '+r.id);for(const e of r.evidence){try{await access(typeof e==='string'?e:e.path);}catch{errors.push('Evidence unavailable '+r.id);}}}
}
const open=rows.filter(r=>r.status!=='PASS');
if(process.argv.includes('--release')){
 if(open.length)errors.push(`${open.length} mandatory requirements remain open`);
 if(issues.issues.some(i=>i.status!=='CLOSED'&&!i.ownerWaiver))errors.push('Unresolved defects');
 if(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim())errors.push('Release requires clean exact candidate');
 const m=JSON.parse(await readFile('dist/build-manifest.json','utf8'));if(m.sourceSha!==sha||m.dirty)errors.push('Build differs from clean candidate');
}
console.log(JSON.stringify({status:errors.length?'FAIL':'PASS',scope:process.argv.includes('--release')?'mandatory release decision':'register structural validation only',open:open.length,verdict:open.length?'PRE-RELEASE':'CANDIDATE',errors},null,2));if(errors.length)process.exitCode=1;
