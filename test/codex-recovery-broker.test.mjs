import test from 'node:test';import assert from 'node:assert/strict';
import {recoverQuotaTasks,recoverAllQuotaTasks,approveRecoveryReviews,listRecoveryReviews,listRecoveryStatus} from '../src/codex-recovery-broker.mjs';
import {CodexAppRetryQueue} from '../src/codex-app-retry-queue.mjs';
import {QuotaQueue} from '../src/quota-queue.mjs';
test('explicit owner request registers desktop candidates and restarts only safe Feishu retries',async()=>{
 const store={data:{users:['owner'],chats:{private:{type:'p2p'}},quotaRetries:{old:{status:'exhausted',event:{sender:{sender_id:{open_id:'owner'}},message:{message_id:'old',content:'{\"text\":\"旧任务\"}'}}},held:{status:'needs_review',event:{sender:{sender_id:{open_id:'owner'}},message:{message_id:'held',content:'{\"text\":\"待核对\"}'}}}}},save(){}};
 const appQuotaQueue=new CodexAppRetryQueue({store,clock:()=>0,inspect:async()=>{},dispatch:async()=>{}});const quotaQueue=new QuotaQueue({store,clock:()=>0,dispatch:async()=>{}});
 const apps=new Map([['app',{store,appQuotaQueue,bot:{quotaQueue}}]]);const context={owner:true,senderType:'user',senderId:'owner',sourceId:'msg',scope:{type:'private',app:'app',chat:'private'},originalText:'恢复飞书和 Codex App 所有因额度中断的任务'};
 const client={initialize:async()=>{},close(){},request:async method=>method==='thread/list'?{data:[{id:'thread',name:'任务'}],nextCursor:null}:{data:[{id:'turn',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'}}]}};
 const result=await recoverAllQuotaTasks(context,{apps,makeClient:()=>client});assert.equal(result.codex.added,1);assert.equal(result.feishu.restarted,1);assert.equal(result.feishu.review,1);assert.equal(store.data.quotaRetries.held.status,'needs_review');
 assert.equal(listRecoveryReviews(context,{apps}).feishu.length,1);
 assert.equal((await recoverAllQuotaTasks({...context,sourceId:'msg2',originalText:'额度不足的任务都恢复'},{apps,makeClient:()=>client})).codex.existing,1);
 assert.equal((await recoverAllQuotaTasks({...context,sourceId:'msg3',originalText:'把因为额度不足停止的任务都恢复'},{apps,makeClient:()=>client})).codex.existing,1);
 assert.equal((await recoverAllQuotaTasks({...context,sourceId:'msg4',originalText:'把飞书和 Codex 的任务一起恢复'},{apps,makeClient:()=>client})).codex.existing,1);
 assert.equal((await recoverAllQuotaTasks({...context,sourceId:'msg5',originalText:'如果额度恢复后，帮我把所有任务继续，可以吗？'},{apps,makeClient:()=>client})).codex.existing,1);
 await assert.rejects(recoverAllQuotaTasks({...context,owner:false},{apps,makeClient:()=>client}),/本人私聊/);
 await assert.rejects(recoverAllQuotaTasks({...context,originalText:'不要恢复所有任务'},{apps,makeClient:()=>client}),/明确说明/);
 await assert.rejects(recoverAllQuotaTasks({...context,originalText:'不恢复所有任务'},{apps,makeClient:()=>client}),/明确说明/);
 await assert.rejects(recoverAllQuotaTasks({...context,originalText:'暂停恢复所有任务'},{apps,makeClient:()=>client}),/明确说明/);
 await assert.rejects(recoverAllQuotaTasks({...context,originalText:'如果把所有任务恢复会怎样？'},{apps,makeClient:()=>client}),/明确说明/);
 await assert.rejects(recoverAllQuotaTasks({...context,originalText:'恢复一个任务'},{apps,makeClient:()=>client}),/明确说明/);
});
test('confirmation applies only to notified tasks in the same owner private chat',()=>{
 const store={data:{users:['owner'],chats:{private:{type:'p2p'}},codexAppRetries:{a:{status:'needs_review',ownerId:'owner',chatId:'private',title:'任务',reason:'中断前可能已执行工具或外部操作，请先核对',reviewNotifiedAt:1}}},save(){}};
 const appQuotaQueue=new CodexAppRetryQueue({store,clock:()=>2,inspect:async()=>{},dispatch:async()=>{}});const apps=new Map([['app',{store,appQuotaQueue}]]);const context={owner:true,senderType:'user',senderId:'owner',sourceId:'reply',scope:{type:'private',app:'app',chat:'private'},originalText:'好，可以继续'};
 assert.equal(approveRecoveryReviews(context,{apps}).approved,1);assert.equal(store.data.codexAppRetries.a.status,'pending');
 assert.throws(()=>approveRecoveryReviews({...context,originalText:'先不要继续'},{apps}),/需要本人确认/);
 assert.throws(()=>approveRecoveryReviews({...context,originalText:'不继续'},{apps}),/需要本人确认/);
 assert.throws(()=>approveRecoveryReviews({...context,originalText:'好，停止'},{apps}),/需要本人确认/);
 assert.throws(()=>approveRecoveryReviews({...context,originalText:'好，不要'},{apps}),/需要本人确认/);
 assert.throws(()=>approveRecoveryReviews({...context,senderId:'stranger'},{apps}),/身份未验证/);
});
test('explicit Feishu confirmation queues held Feishu task without changing App tasks',()=>{
 const store={data:{users:['owner'],chats:{private:{type:'p2p'}},quotaRetries:{held:{status:'needs_review',event:{sender:{sender_id:{open_id:'owner'}},message:{message_id:'m'}}}}},save(){}};const appQuotaQueue=new CodexAppRetryQueue({store,clock:()=>1,inspect:async()=>{},dispatch:async()=>{}});const quotaQueue=new QuotaQueue({store,clock:()=>1,intervalMs:30,dispatch:async()=>{}});const apps=new Map([['app',{store,appQuotaQueue,bot:{quotaQueue}}]]);const ctx={owner:true,senderType:'user',senderId:'owner',sourceId:'reply',scope:{type:'private',app:'app',chat:'private'},originalText:'这条飞书任务确认继续'};
 const result=approveRecoveryReviews(ctx,{apps},{scope:'feishu'});assert.equal(result.feishu.approved,1);assert.equal(store.data.quotaRetries.held.event.quotaReviewApproved,true);assert.equal(store.data.quotaRetries.held.nextAt,31);
});

test('natural request targets the intended scope and task without a fixed phrase',async()=>{
 const store={data:{users:['owner'],chats:{private:{type:'p2p'}},quotaRetries:{old:{status:'exhausted',event:{sender:{sender_id:{open_id:'owner'}},message:{message_id:'old',content:JSON.stringify({text:'处理发票'})}}}}},save(){}};
 const appQuotaQueue=new CodexAppRetryQueue({store,clock:()=>100,inspect:async()=>{},dispatch:async()=>{}});const quotaQueue=new QuotaQueue({store,clock:()=>100,dispatch:async()=>{}});const apps=new Map([['app',{store,appQuotaQueue,bot:{quotaQueue}}]]);const ctx={owner:true,senderType:'user',senderId:'owner',sourceId:'msg',scope:{type:'private',app:'app',chat:'private'},originalText:'续跑微博任务'};
 const makeClient=()=>({initialize:async()=>{},close(){},request:async method=>method==='thread/list'?{data:[{id:'a',name:'微博内容归档'},{id:'b',name:'音乐记录'}],nextCursor:null}:{data:[{id:'turn',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'}}]}});
 let result=await recoverQuotaTasks(ctx,{apps,makeClient,kick:()=>{}},{scope:'codex',target:'微博'});assert.deepEqual(result.codex.candidates,['微博内容归档']);assert.equal(store.data.quotaRetries.old.status,'exhausted');assert.equal(Object.values(store.data.codexAppRetries)[0].nextAt,100);
 result=await recoverQuotaTasks({...ctx,sourceId:'msg2',originalText:'续跑任务'},{apps,makeClient,kick:()=>{}},{});assert.equal(result.codex.added,1);assert.equal(result.feishu.restarted,1);
 await assert.rejects(recoverQuotaTasks({...ctx,originalText:'不要续跑微博'},{apps,makeClient,kick:()=>{}},{target:'微博'}),/明确说明/);
});
test('owner can inspect scoped recovery state without disclosing messages or other owners',()=>{const store={data:{users:['owner'],chats:{private:{type:'p2p'}},codexAppRetries:{a:{ownerId:'owner',chatId:'private',title:'任务',status:'pending',createdAt:1,nextAt:10,attempts:2,lastAttemptKind:'busy',lastAttemptAt:5},b:{ownerId:'other',chatId:'private',title:'other secret',status:'pending'},c:{ownerId:'owner',chatId:'private',title:'token=secretvalue',status:'expired'}},quotaRetries:{a:{status:'needs_review',event:{sender:{sender_id:{open_id:'owner'}},message:{content:'private raw text'}}}}},save(){}};const apps=new Map([['app',{store}]]);const ctx={owner:true,senderType:'user',senderId:'owner',sourceId:'q',scope:{type:'private',app:'app',chat:'private'}};const result=listRecoveryStatus(ctx,{apps});assert.equal(result.codex.length,2);assert.equal(result.codex.find(x=>x.title==='任务').lastAttemptKind,'busy');assert.equal(result.feishu.needs_review,1);assert.doesNotMatch(JSON.stringify(result),/other secret|private raw text|secretvalue/);assert.throws(()=>listRecoveryStatus({...ctx,owner:false},{apps}),/本人私聊/);});
test('owner recovery never lists or restarts another sender’s queued Feishu task',async()=>{const store={data:{users:['owner'],chats:{private:{type:'p2p'}},quotaRetries:{mine:{status:'expired',event:{sender:{sender_id:{open_id:'owner'}},message:{message_id:'mine',content:JSON.stringify({text:'我的任务'})}}},other:{status:'expired',event:{sender:{sender_id:{open_id:'other'}},message:{message_id:'other',content:JSON.stringify({text:'他人的任务'})}}}}},save(){}};const quotaQueue=new QuotaQueue({store,clock:()=>1,dispatch:async()=>{}});const appQuotaQueue=new CodexAppRetryQueue({store,clock:()=>1,inspect:async()=>{},dispatch:async()=>{}});const apps=new Map([['app',{store,bot:{quotaQueue},appQuotaQueue}]]);const ctx={owner:true,senderType:'user',senderId:'owner',sourceId:'request',scope:{type:'private',app:'app',chat:'private'},originalText:'继续所有飞书任务'};await recoverQuotaTasks(ctx,{apps,kick:()=>{}},{scope:'feishu'});assert.equal(store.data.quotaRetries.mine.status,'pending');assert.equal(store.data.quotaRetries.other.status,'expired');assert.equal(listRecoveryStatus(ctx,{apps}).feishu.expired,undefined);});
