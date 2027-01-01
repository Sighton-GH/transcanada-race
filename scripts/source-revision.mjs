import {execFileSync} from 'node:child_process';

/** A clean commit can be reconstructed later. A dirty or source-less build
 * is deliberately unpinned, since HEAD does not identify what was compiled. */
export function cleanSourceRevision(cwd=process.cwd()){
  try{
    const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
    const revision=git('rev-parse','HEAD');
    return /^[0-9a-f]{40}$/.test(revision)&&!git('status','--porcelain')?revision:undefined;
  }catch{return undefined;}
}
