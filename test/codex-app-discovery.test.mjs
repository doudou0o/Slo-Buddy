import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverQuotaFailedAppThreads,isQuotaFailedTurn} from '../src/codex-app-discovery.mjs';

test('only a failed turn with an explicit quota error is eligible',()=>{
 assert.equal(isQuotaFailedTurn({status:'failed',error:{codexErrorInfo:'usageLimitExceeded'}}),true);
 assert.equal(isQuotaFailedTurn({status:'failed',error:{message:'You’ve hit your usage limit'}}),true);
 for(const t of [{status:'completed',error:{codexErrorInfo:'usageLimitExceeded'}},{status:'interrupted',error:null},{status:'failed',error:{message:'HTTP 429'}},{status:'failed',error:{message:'timeout'}}])assert.equal(isQuotaFailedTurn(t),false);
});

test('paginates, only checks latest turn and never declares desktop activity idle',async()=>{
 const calls=[];const client={request:async(method,p)=>{calls.push([method,p]);if(method==='thread/list')return p.cursor?{data:[{id:'b',name:'B'}],nextCursor:null}:{data:[{id:'a',name:'A'}],nextCursor:'next'};return {data:p.threadId==='a'?[{id:'old',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'}}]:[{id:'new',status:'completed'}]};}};
 const r=await discoverQuotaFailedAppThreads(client);assert.equal(r.scanned,2);assert.deepEqual(r.matches,[{threadId:'a',title:'A',turnId:'old',failedAt:null,desktopActivity:'unknown'}]);assert.equal(calls.filter(([x])=>x==='thread/list').length,2);assert.ok(calls.filter(([x])=>x==='thread/turns/list').every(([,p])=>p.limit===1));
});

test('incomplete pagination and turn reads fail closed',async()=>{
 const repeated={request:async method=>method==='thread/list'?{data:[],nextCursor:'same'}:{data:[]}};
 await assert.rejects(discoverQuotaFailedAppThreads(repeated),/分页重复/);
 const broken={request:async method=>method==='thread/list'?{data:[{id:'a'}]}:{}};
 await assert.rejects(discoverQuotaFailedAppThreads(broken),/最新状态/);
});
