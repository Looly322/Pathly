import test from 'node:test';import assert from 'node:assert/strict';
import {emptyLedger,addExpense,ledgerSummary,readLedger,commitLedger} from '../src/travel/ledger.js';
test('upstream expense engine converts frozen rates and settles selected people',()=>{
 let l={...emptyLedger(),people:['我','小林']};l=addExpense(l,{what:'unit expense',amount:14,currency:'USD',rate:.14,paidBy:'我',split:['我','小林'],date:'2026-12-02'});
 const s=ledgerSummary(l);assert.equal(Math.round(s.total),100);assert.deepEqual(s.settlements,[{from:'小林',to:'我',amount:50}]);assert.equal(l.expenses[0].amount,14);
 assert.throws(()=>addExpense(l,{what:'invalid',amount:1,currency:'USD',paidBy:'我',split:['我']}),/汇率/);
});
test('storage retains newer ledger and rejects corrupt records',()=>{
 const data=new Map(),store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const saved=commitLedger('a',emptyLedger(),store);assert.deepEqual(readLedger('a',null,1,store),saved);
 assert.throws(()=>readLedger('a',{version:1,updatedAt:Date.now()+10000,people:[]},1,store),/格式/);
});
