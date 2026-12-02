// Bounded permutation search over a single day's existing stops.
// The existing scheduler remains the authority for meals, hours, hotel and budget.
// No stops are removed and no visit durations are shortened to improve the score.
export function constrainedOrdering(items,{evaluate,score,accept=()=>true,maxEvaluations=720}={}){
 const baseline=evaluate(items);let best=baseline,bestItems=[...items],evaluations=1;
 let bestScore=baseline.conflicts.length?Infinity:score(baseline);
 const used=new Set(),prefix=[];
 function visit(){
  if(evaluations>=maxEvaluations)return;
  if(prefix.length===items.length){
   const candidate=evaluate(prefix);evaluations++;
   if(candidate.conflicts.length||!accept(baseline,candidate))return;
   const value=score(candidate);
   if(Number.isFinite(value)&&value+1e-6<bestScore){bestScore=value;best=candidate;bestItems=[...prefix];}
   return;
  }
  for(let i=0;i<items.length;i++){
   if(used.has(i))continue;
   used.add(i);prefix.push(items[i]);visit();prefix.pop();used.delete(i);
   if(evaluations>=maxEvaluations)break;
  }
 }
 if(items.length>1)visit();
 return {items:bestItems,schedule:best,evaluations,exhausted:evaluations>=maxEvaluations};
}
