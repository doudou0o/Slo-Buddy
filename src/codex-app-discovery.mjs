import {spawn} from 'node:child_process';
import readline from 'node:readline';

// A separate app-server can inspect persisted history, but its runtime status is
// process-local. Never treat "notLoaded" here as proof that the desktop is idle.
export function createAppServerClient({command='codex', spawnProcess=spawn, timeoutMs=15000}={}) {
 const child=spawnProcess(command,['app-server'],{stdio:['pipe','pipe','pipe']});
 const lines=readline.createInterface({input:child.stdout});
 const pending=new Map(); let nextId=0, closed=false;
 const failAll=error=>{closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(error);}pending.clear();};
 child.stderr.resume();
 child.stdin.on('error',failAll);
 child.on('error',failAll);child.on('exit',()=>failAll(new Error('Codex app-server 已退出')));
 lines.on('line',line=>{let message;try{message=JSON.parse(line)}catch{return;}const p=pending.get(message.id);if(!p)return;pending.delete(message.id);clearTimeout(p.timer);if(message.error)p.reject(new Error(message.error.message||'Codex app-server 请求失败'));else p.resolve(message.result);});
 function request(method,params={}){if(closed)return Promise.reject(new Error('Codex app-server 不可用'));const id=++nextId;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error('Codex app-server 请求超时'));},timeoutMs);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({id,method,params})+'\n',error=>{if(error&&pending.has(id)){pending.delete(id);clearTimeout(timer);reject(error);}});});}
 return {request,async initialize(){await request('initialize',{clientInfo:{name:'everbuddy_discovery',title:'EverBuddy',version:'1.0'}});child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');},close(){if(!closed){failAll(new Error('Codex app-server 已关闭'));lines.close();child.kill();}}};
}

export function isQuotaFailedTurn(turn){
 if(turn?.status!=='failed'||!turn.error)return false;
 return turn.error.codexErrorInfo==='usageLimitExceeded'||/\b(?:usage_limit_reached|subscription_sharing_usage_limit_exceeded)\b/i.test(String(turn.error.message||''))||/you(?:'|’)ve hit your usage limit/i.test(String(turn.error.message||''));
}

// Only the latest turn counts. A successful later turn supersedes an old error.
export async function discoverQuotaFailedAppThreads(client,{pageSize=100,maxThreads=1000}={}){
 let cursor=null, scanned=0;const matches=[];const cursors=new Set();
 do {
  const response=await client.request('thread/list',{limit:pageSize,sortKey:'updated_at',sourceKinds:['vscode'],archived:false,useStateDbOnly:true,...(cursor?{cursor}:{})});
  if(!Array.isArray(response?.data))throw new Error('无法完整读取 Codex 会话列表');
  for(const thread of response.data){
   if(++scanned>maxThreads)throw new Error('Codex 会话超过扫描上限，结果不完整');
   if(!thread?.id)throw new Error('Codex 会话缺少标识，结果不完整');
   const turns=await client.request('thread/turns/list',{threadId:thread.id,limit:1,sortDirection:'desc',itemsView:'notLoaded'});
   if(!Array.isArray(turns?.data))throw new Error('无法读取 Codex 会话的最新状态');
   const last=turns.data[0];if(isQuotaFailedTurn(last))matches.push({threadId:thread.id,title:thread.name||null,turnId:last.id,failedAt:last.completedAt||last.startedAt||null,desktopActivity:'unknown'});
  }
  cursor=response.nextCursor||null;if(cursor){if(cursors.has(cursor))throw new Error('Codex 会话分页重复，结果不完整');cursors.add(cursor);}
 }while(cursor);
 return {scanned,matches};
}
