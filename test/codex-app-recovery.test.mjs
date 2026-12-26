import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {PassThrough} from 'node:stream';
import {inspectAppRecovery,resumeAppThread,reconcileQuotaFailure,RESUME_PROMPT} from '../src/codex-app-recovery.mjs';
const job={threadId:'thread',failedTurnId:'turn'};
const permissions={getPermissions:()=>({approval:'never',sandbox:{type:'disabled'}})};
function client(turn,thread={source:'vscode',cwd:'/tmp',model:'gpt-5.6-terra'}){return {request:async method=>method==='thread/read'?{thread}:{data:[turn]}};}
test('preflight requires same failed turn, and pauses on any prior tool action',async()=>{
 const failed={id:'turn',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'},items:[{type:'userMessage'}],itemsView:'full'};
 assert.equal((await inspectAppRecovery(client(failed),job,permissions)).kind,'ready');
 assert.equal((await inspectAppRecovery(client({...failed,id:'new'}),job)).kind,'superseded');
 assert.equal((await inspectAppRecovery(client({...failed,items:[{type:'commandExecution'}]}),job)).kind,'review');
 assert.equal((await inspectAppRecovery(client({...failed,items:[{type:'commandExecution'}]}),{...job,reviewApprovedAt:1},permissions)).kind,'ready');
 assert.equal((await inspectAppRecovery(client(failed),job,{getPermissions:()=>({approval:'on-request',sandbox:{type:'workspace-write'}})})).kind,'review');
 assert.equal((await inspectAppRecovery(client(failed,{source:'exec',cwd:'/tmp',model:'x'}),job)).kind,'review');
});
test('old scheduled heartbeat never runs automatically even after generic review approval',async()=>{
 const failed={id:'turn',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'},itemsView:'full',items:[{type:'userMessage',content:[{type:'text',text:'\n<heartbeat>\n<automation_id>old</automation_id>\n</heartbeat>'}]}]};
 const result=await inspectAppRecovery(client(failed),{...job,reviewApprovedAt:1},permissions);assert.equal(result.kind,'review');assert.match(result.reason,/定时任务/);
});
function fakeProcess(lines,err='',code=0){return ()=>{const p=new EventEmitter();p.stdout=new PassThrough();p.stderr=new PassThrough();p.kill=()=>{};queueMicrotask(()=>{for(const line of lines)p.stdout.write(JSON.stringify(line)+'\n');p.stdout.end();p.stderr.end(err);p.emit('close',code);});return p;};}
test('resume requires matching thread and terminal success; writer lock is busy',async()=>{
 const state={cwd:'/tmp',model:'gpt-5.6-terra',permissions:'full-never'};
 assert.deepEqual(await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'turn.completed'}])}),{kind:'completed'});
 assert.deepEqual(await resumeAppThread(job,state,{spawnProcess:fakeProcess([],'thread-store conflict: already has an active writer',1)}),{kind:'busy'});
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'item.started',item:{type:'command_execution'}}],'thread-store conflict',1)})).kind,'review');
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'turn.completed'}],'thread-store conflict',0)})).kind,'review');
 assert.deepEqual(await resumeAppThread(job,state,{spawnProcess:fakeProcess([],'usage_limit_reached',1)}),{kind:'quota'});
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'item.started',item:{type:'command_execution'}}],'usage_limit_reached',1)})).kind,'review');
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'item.updated',item:{type:'future_unknown_tool'}}],'usage_limit_reached',1)})).kind,'review');
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'thread'},{type:'item.completed',item:{type:'agent_message'}}],'usage_limit_reached',1)})).kind,'quota');
 assert.equal((await resumeAppThread(job,state,{spawnProcess:fakeProcess([{type:'thread.started',thread_id:'different'},{type:'turn.completed'}])})).kind,'review');
});
test('reconciliation follows only our own new tool-free quota-failed turn',async()=>{
 const failure={id:'next',status:'failed',error:{codexErrorInfo:'usageLimitExceeded'},items:[{type:'userMessage',content:[{type:'text',text:RESUME_PROMPT}]}]};
 assert.deepEqual(await reconcileQuotaFailure(client(failure),job),{kind:'same',turnId:'next'});
 assert.deepEqual(await reconcileQuotaFailure(client({...failure,items:[{type:'userMessage',content:[{type:'text',text:'different'}]}]}),job),{kind:'review'});
 assert.deepEqual(await reconcileQuotaFailure(client({...failure,items:[...failure.items,{type:'commandExecution'}]}),job),{kind:'review'});
 assert.deepEqual(await reconcileQuotaFailure(client({...failure,id:'turn'}),job),{kind:'same',turnId:'turn'});
});
