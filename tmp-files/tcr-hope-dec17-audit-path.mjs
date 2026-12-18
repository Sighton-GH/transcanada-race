import {pathToFileURL} from 'node:url';
import {realpathSync, appendFileSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const invoked=process.argv[1];
if(invoked?.endsWith('scripts/check-requirements.mjs') && invoked.includes('tcr-git-audit-fixture-')){
 const path = resolve(invoked);
 const bytes=readFileSync(path);
 appendFileSync('/tmp/tcr-hope-dec17-audit-path.log', JSON.stringify({cwd:process.cwd(), path, real:realpathSync(path), expected:pathToFileURL(path).href, size:bytes.length, sha:createHash('sha256').update(bytes).digest('hex'), end:bytes.toString().slice(-160)})+'\n');
}
