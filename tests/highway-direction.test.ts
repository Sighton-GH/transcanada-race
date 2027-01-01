import {expect,it} from 'vitest';
import {directionCandidates} from '../scripts/highway-direction.mjs';
it('flags a divided road lying substantially closer to the mapped opposing line even under the usual drift threshold',()=>{
  const rows=[
    {id:'wrong-side',one:true,und:false,d:8.883,oppD:.073},
    {id:'correct-side',one:true,und:false,d:2,oppD:12},
    {id:'small-noise',one:true,und:false,d:4.1,oppD:2.2},
    {id:'similar-distance',one:true,und:false,d:7,oppD:5.4},
    {id:'two-way',one:false,und:true,d:8,oppD:.2},
    {id:'undivided-model',one:true,und:true,d:8,oppD:.2},
    {id:'no-opposite',one:true,und:false,d:9},
  ];
  expect(rows[0]!.d).toBeLessThan(12); // The previous maximum-drift gate passes this.
  expect(directionCandidates(rows).map(r=>r.id)).toEqual(['wrong-side']);
});
