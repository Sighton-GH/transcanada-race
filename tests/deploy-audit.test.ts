import {describe,it,expect} from 'vitest';
// @ts-expect-error The deploy verifier is a directly executable Node ESM module.
import {externalRuntimeReferences} from '../scripts/runtime-references.mjs';
describe('static runtime dependency audit',()=>{
 it('rejects remote scripts, styles, media and programmatic loads',()=>{
  for(const fixture of ['<script src="https://example.test/a.js">','<link rel="stylesheet" href="https://example.test/a.css">','<img src="https://example.test/a.jpg">','background:url(https://example.test/a.png)','fetch("https://example.test/api")','new Worker("https://example.test/a.js")','import("https://example.test/a.js")'])expect(externalRuntimeReferences(fixture)).toHaveLength(1);
 });
 it('permits attribution navigation and bundled assets',()=>{
  expect(externalRuntimeReferences('<a href="https://natural-resources.canada.ca/">Data source</a><script src="/assets/app.js"></script>')).toEqual([]);
 });
});
