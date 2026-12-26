import {spawn} from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {isQuotaFailedTurn} from './codex-app-discovery.mjs';
import {isCodexQuotaExhausted} from './quota-errors.mjs';

export const RESUME_PROMPT='本人已在飞书明确要求继续这个因额度不足中断的任务。先核对本会话最新目标和此前完成的工作；如果可能已经写文件、发送消息、创建提醒或产生其他副作用，先检查实际状态，无法确认时停止并说明需要本人核对。不要重复执行已完成操作，不要更改原有权限或目标。可以安全继续时从中断处继续，并在结束时报告真实进展。';
const harmless=new Set(['userMessage','agentMessage','reasoning','plan']);

export async function reconcileQuotaFailure(client,job){
 const response=await client.request('thread/turns/list',{threadId:job.threadId,limit:1,sortDirection:'desc',itemsView:'full'});const turn=response?.data?.[0];
 if(!turn||!isQuotaFailedTurn(turn)||!Array.isArray(turn.items))return {kind:'review'};
 if(turn.id===job.failedTurnId)return {kind:'same',turnId:turn.id};
 if(turn.items.some(item=>!harmless.has(item.type)))return {kind:'review'};
 const messages=turn.items.filter(item=>item.type==='userMessage');
 const exact=messages.some(item=>Array.isArray(item.content)&&item.content.some(part=>part?.text===RESUME_PROMPT));
 return exact&&turn.id?{kind:'same',turnId:turn.id}:{kind:'review'};
}

export function readStoredPermissions(threadId){
 const db=new DatabaseSync(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'state_5.sqlite'),{readOnly:true});
 try{const row=db.prepare('SELECT approval_mode,sandbox_policy FROM threads WHERE id = ?').get(threadId);if(!row)return null;return {approval:row.approval_mode,sandbox:JSON.parse(row.sandbox_policy)};}finally{db.close();}
}
export async function inspectAppRecovery(client,job,{getPermissions=readStoredPermissions}={}){
 const record=await client.request('thread/read',{threadId:job.threadId});const thread=record?.thread;
 if(!thread||thread.source!=='vscode'||thread.ephemeral||!thread.cwd||!thread.model)return {kind:'review',reason:'无法确认原桌面会话的环境'};
 const turns=await client.request('thread/turns/list',{threadId:job.threadId,limit:1,sortDirection:'desc',itemsView:'full'});
 if(!Array.isArray(turns?.data))return {kind:'review',reason:'无法读取最近一轮'};
 const last=turns.data[0];
 if(!last||last.id!==job.failedTurnId||!isQuotaFailedTurn(last))return {kind:'superseded'};
 if(!Array.isArray(last.items)||last.itemsView==='notLoaded')return {kind:'review',reason:'无法核对中断前的操作'};
 // A scheduled heartbeat is a time-bound invocation, not an ordinary user
 // request. Replaying its old instructions can send stale notifications or
 // alter the current schedule even when the failed turn ran no tools.
 if(last.items.some(item=>item.type==='userMessage'&&Array.isArray(item.content)&&item.content.some(part=>typeof part.text==='string'&&/^\s*<heartbeat(?:\s|>)/i.test(part.text))))return {kind:'review',reason:'这是定时任务的旧触发，请先核对当前计划和执行结果，不能直接重放'};
 if(last.items.some(item=>!harmless.has(item.type))&&job.reviewApprovedAt===undefined)return {kind:'review',reason:'中断前可能已执行工具或外部操作，请先核对'};
 let permissions;try{permissions=await getPermissions(job.threadId);}catch{return {kind:'review',reason:'无法核对原会话权限'};}
 // Preserve the original full-access / no-prompt profile exactly. Other
 // profiles require interactive approval or richer policy mapping and are
 // never silently promoted to full access.
 if(permissions?.approval!=='never'||!['disabled','danger-full-access'].includes(permissions?.sandbox?.type))return {kind:'review',reason:'此会话的原权限需要交互式恢复，未自动修改权限'};
 return {kind:'ready',cwd:thread.cwd,model:thread.model,permissions:'full-never'};
}

// Use the same executable as the desktop app, not the older SDK-bundled CLI.
// The thread store acquires an exclusive writer lock before a new turn starts.
export function resumeAppThread(job,state,{spawnProcess=spawn,command='codex',timeoutMs=3600000,prompt=RESUME_PROMPT}={}){
 return new Promise(resolve=>{
  if(!state?.cwd||!state?.model||state.permissions!=='full-never'||!/^[A-Za-z0-9_.-]+$/.test(state.model))return resolve({kind:'review',reason:'原会话环境不完整'});
  let proc;try{proc=spawnProcess(command,['exec','resume','--skip-git-repo-check','--json','-c','sandbox_mode="danger-full-access"','-c','approval_policy="never"','-m',state.model,job.threadId,prompt],{cwd:state.cwd,stdio:['ignore','pipe','pipe']});}catch{return resolve({kind:'review',reason:'无法启动续跑'});}
  let stderr='',failure='',completed=false,threadSeen=false,settled=false,timedOut=false,toolObserved=false;
  const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);resolve(result);};
  const timer=setTimeout(()=>{timedOut=true;proc.kill('SIGTERM');},timeoutMs);timer.unref?.();
  proc.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-100000);});
  readline.createInterface({input:proc.stdout}).on('line',line=>{let e;try{e=JSON.parse(line)}catch{return;}
   // Unknown future item types are not proven side-effect-free. A started,
   // updated or completed tool item must prevent automatic replay on error.
   if(['item.started','item.updated','item.completed'].includes(e.type)&&!['agent_message','reasoning','todo_list','error'].includes(e.item?.type))toolObserved=true;
   if(e.type==='thread.started'){if(e.thread_id!==job.threadId){failure='恢复的会话标识不一致';proc.kill('SIGTERM');}else threadSeen=true;}
   if(e.type==='error'||e.type==='turn.failed')failure=String(e.error?.message||e.message||'续跑失败');
   if(e.type==='turn.completed')completed=true;
  });
  proc.on('error',()=>finish({kind:'review',reason:'无法启动续跑'}));
  proc.on('close',code=>{
   const error=failure+'\n'+stderr;
   if(timedOut)return finish({kind:'review',reason:'续跑超时，可能已有操作，请先核对'});
   if(/already has an active writer|thread-store conflict/i.test(error))return finish(toolObserved||completed?{kind:'review',reason:'续跑期间可能已执行工具或外部操作，请先核对'}:{kind:'busy'});
   if(isCodexQuotaExhausted(error))return finish(toolObserved?{kind:'review',reason:'续跑期间可能已执行工具或外部操作，请先核对'}:{kind:'quota'});
   if(code===0&&threadSeen&&completed)return finish({kind:'completed'});
   return finish({kind:'review',reason:'续跑结果未确认，请查看原会话'});
  });
 });
}
