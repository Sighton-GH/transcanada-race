import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cleanSourceRevision } from '../scripts/source-revision.mjs';

it('pins only a genuinely clean source commit and never attributes dirty code to HEAD',()=>{
 const cwd=mkdtempSync(join(tmpdir(),'tcr-source-rev-'));
 try{
  expect(cleanSourceRevision(cwd)).toBeUndefined();
  const git=(...args:string[])=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  git('init','-q');expect(cleanSourceRevision(cwd)).toBeUndefined();
  const source=join(cwd,'source.txt');writeFileSync(source,'original');
  git('add','source.txt');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture');
  const sha=git('rev-parse','HEAD');expect(cleanSourceRevision(cwd)).toBe(sha);
  writeFileSync(source,'uncommitted');expect(cleanSourceRevision(cwd)).toBeUndefined();
  git('restore','source.txt');expect(cleanSourceRevision(cwd)).toBe(sha);
  writeFileSync(join(cwd,'new.txt'),'untracked');expect(cleanSourceRevision(cwd)).toBeUndefined();
 }finally{rmSync(cwd,{recursive:true,force:true});}
});
