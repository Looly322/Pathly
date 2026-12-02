import {toHome,balances,settleUp,spendByCategory} from '../vendor/trip-planner/expenses.js';
const copy=value=>JSON.parse(JSON.stringify(value));
export const ledgerKey=id=>'pathly.ledger.v1:'+id;
export function emptyLedger(people=1){return {version:1,people:Array.from({length:Math.max(1,Math.min(12,people))},(_,i)=>i?'同行者 '+(i+1):'我'),home:'CNY',rates:{},expenses:[],updatedAt:0};}
export function readLedger(id,snapshot,people,storage=localStorage){
 const saved=JSON.parse(storage.getItem(ledgerKey(id))||'null');
 const value=saved?.version===1&&saved.updatedAt>(snapshot?.updatedAt||0)?saved:snapshot;
 if(value?.version!==1)return emptyLedger(people);
 if(!Array.isArray(value.people)||!value.people.length||value.people.length>12||value.people.some(p=>typeof p!=='string'||['__proto__','constructor','prototype'].includes(p))||!Array.isArray(value.expenses)||value.home!=='CNY')throw Error('账本格式无效');
 if(value.expenses.some(e=>!Number.isFinite(e.amount)||e.amount<=0||!value.people.includes(e.paidBy)||!Array.isArray(e.split)||!e.split.length||e.split.some(p=>!value.people.includes(p))||!Number.isFinite(e.rate)||e.rate<=0))throw Error('消费记录无效');
 return copy(value);
}
export function commitLedger(id,value,storage=localStorage){const next={...copy(value),updatedAt:Date.now()};storage.setItem(ledgerKey(id),JSON.stringify(next));return next;}
export function addExpense(ledger,input){
 const next=copy(ledger),amount=Number(input.amount),split=[...new Set(input.split||[])];
 if(!input.what?.trim()||input.what.length>160||!Number.isFinite(amount)||amount<=0||amount>1e8)throw Error('请填写消费名称和有效金额。');
 if(!next.people.includes(input.paidBy)||!split.length||split.some(p=>!next.people.includes(p)))throw Error('请选择付款人和参与分摊的同行者。');
 const currency=String(input.currency||next.home).toUpperCase();
 if(!['CNY','EUR','USD','JPY','GBP'].includes(currency))throw Error('请选择支持的币种。');
 if(currency!==next.home){const rate=Number(input.rate);if(!Number.isFinite(rate)||rate<=0)throw Error('请填写这笔消费的实际换算汇率。');}
 // Freeze a per-entry manual conversion: later rate edits must not rewrite old expenses.
 const rate=currency===next.home?1:Number(input.rate);
 next.expenses.push({id:crypto.randomUUID(),what:input.what.trim(),category:input.category||'其他',amount,currency,paidBy:input.paidBy,split,date:input.date,rate,t:Date.now()});
 return next;
}
export function ledgerSummary(ledger){
 const converted=ledger.expenses.map(e=>({...e,amount:toHome(e.amount,e.currency,{[e.currency]:e.rate},ledger.home),currency:ledger.home}));
 if(converted.some(e=>!Number.isFinite(e.amount)))throw Error('有一笔消费缺少有效汇率，请检查记录。');
 const net=balances(converted,ledger.people,{},ledger.home);
 const categories=spendByCategory(converted,{},ledger.home),days={};for(const e of converted)days[e.date]=(days[e.date]||0)+e.amount;
 return {total:converted.reduce((n,e)=>n+e.amount,0),categories,days,balances:net,settlements:settleUp(net)};
}
