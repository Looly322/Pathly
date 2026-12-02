import test from 'node:test';
import assert from 'node:assert/strict';
import {constrainedOrdering} from '../src/planner/constrainedOrdering.js';
const evaluate=items=>({conflicts:items.indexOf('early')>1?['openingHours']:[],items:[...items]});
const score=s=>s.items.join(',')==='early,near,far'?10:30;
test('finds feasible improvement without deleting any stops',()=>{
 const input=['near','early','far'];const result=constrainedOrdering(input,{evaluate,score});
 assert.equal(score(result.schedule),10);assert.deepEqual([...result.items].sort(),[...input].sort());assert.deepEqual(input,['near','early','far']);
});
test('respects fixed positions through scheduler acceptance',()=>{
 const result=constrainedOrdering(['near','early','far'],{evaluate,score,accept:(a,b)=>a.items[0]===b.items[0]});
 assert.equal(result.items[0],'near');
});
test('bounded search returns unchanged baseline when no improvement is legal',()=>{
 const input=['near','early','far'];const result=constrainedOrdering(input,{evaluate,score,maxEvaluations:2,accept:()=>false});
 assert.deepEqual(result.items,input);assert.equal(result.evaluations,2);
});
