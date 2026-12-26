import crypto from 'node:crypto';

// Separate records share the Bot's existing durable store and retry timer.
// The callbacks must independently revalidate identity and the latest turn.
export class CodexAppRetryQueue {
 constructor({store,inspect,dispatch,reconcileQuota=async()=>({kind:'review'}),notify=async()=>{},clock=Date.now,intervalMs=30*60*1000,maxAgeMs=5*3600000,maxAttempts=10,maxConcurrent=3}){
  if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>10)throw Error('续跑并发配置无效');
  Object.assign(this,{store,inspect,dispatch,reconcileQuota,notify,clock,intervalMs,maxAgeMs,maxAttempts,maxConcurrent});this.running=false;store.data.codexAppRetries??={};
  for(const job of Object.values(store.data.codexAppRetries))if(job.status==='running'||(job.status==='pending'&&job.queueVersion!==1)){job.status='needs_review';job.reason='迁移或重启后的状态需要先核对';}store.save();
 }
 enqueue(matches,{ownerId,chatId,requestId,immediate=false,notBefore=0}){
  if(!ownerId||!chatId||!requestId||!Array.isArray(matches))throw Error('缺少已验证的本人请求');
  if(matches.some(match=>!match?.threadId||!match?.turnId))throw Error('候选会话缺少标识');
  let added=0,existing=0,ready=0;const jobs=this.store.data.codexAppRetries;
  for(const match of matches){
   const id=crypto.createHash('sha256').update(ownerId+'\0'+match.threadId+'\0'+match.turnId).digest('hex');
   const active=Object.values(jobs).find(j=>j.ownerId===ownerId&&j.threadId===match.threadId&&['pending','running','needs_review'].includes(j.status));
   if(active){existing++;if(immediate&&active.status==='pending'&&(active.nextAt>this.clock()||notBefore>this.clock())){active.nextAt=Math.max(this.clock(),notBefore||0);if(notBefore>this.clock()&&active.attempts===0)active.createdAt=notBefore;if(active.attempts===0&&!active.initialImmediate){active.attemptLimit=(active.attemptLimit||this.maxAttempts)+1;active.initialImmediate=true;}if(active.nextAt<=this.clock())ready++;}continue;}
   if(jobs[id]&&['pending','running','needs_review','completed'].includes(jobs[id].status)){existing++;continue;}
   const start=Math.max(this.clock(),notBefore||0);jobs[id]={id,threadId:match.threadId,failedTurnId:match.turnId,title:match.title||null,ownerId,chatId,requestId,createdAt:start,nextAt:start+(immediate?0:this.intervalMs),attempts:0,queueVersion:1,attemptLimit:this.maxAttempts+(immediate?1:0),initialImmediate:immediate,status:'pending'};added++;
  }
  this.store.save();return ready?{added,existing,ready}:{added,existing};
 }
 cancel(ownerId,chatId){let n=0;for(const j of Object.values(this.store.data.codexAppRetries))if(j.ownerId===ownerId&&j.chatId===chatId){if(['pending','needs_review'].includes(j.status)){j.status='cancelled';n++;}else if(j.status==='running'&&!j.cancelRequested){j.cancelRequested=true;n++;}}if(n)this.store.save();return n;}
 listReview(ownerId,chatId){return Object.values(this.store.data.codexAppRetries).filter(j=>j.ownerId===ownerId&&j.chatId===chatId&&j.status==='needs_review').map(j=>({title:j.title||'未命名会话',reason:j.reason||'续跑状态不确定'}));}
 approveReviewed(ownerId,chatId,requestId,{title='',all=false}={}){
  const pending=Object.values(this.store.data.codexAppRetries).filter(j=>j.ownerId===ownerId&&j.chatId===chatId&&j.status==='needs_review');
  const candidates=title?pending.filter(j=>j.title===title):pending;if(title&&candidates.length!==1)throw Error('待核对的任务名称不唯一或不存在');
  if(!title&&!all&&candidates.length>1)throw Error('有多项待核对任务，请说明要继续哪项或明确同意全部继续');
  let approved=0,unavailable=0;for(const j of candidates){
   if(j.reason!=='中断前可能已执行工具或外部操作，请先核对'||j.reviewNotifiedAt===undefined){unavailable++;continue;}
   j.status='pending';j.queueVersion=1;j.reviewApprovedAt=this.clock();j.requestId=requestId;j.createdAt=this.clock();j.nextAt=j.createdAt+this.intervalMs;j.attempts=0;delete j.reason;approved++;
  }
  if(approved)this.store.save();return {approved,unavailable};
 }
 async tick(){if(this.running)return;this.running=true;try{const pending=Object.values(this.store.data.codexAppRetries);let next=0;const worker=async()=>{while(next<pending.length){const job=pending[next++];await this.process(job)}};const outcomes=await Promise.allSettled(Array.from({length:Math.min(this.maxConcurrent,pending.length)},worker));const failure=outcomes.find(x=>x.status==='rejected');if(failure)throw failure.reason;}finally{this.running=false;}}
 async process(job){
  if(job.status!=='pending'||job.nextAt>this.clock())return;
  const expiryMessage=()=>job.lastAttemptKind==='busy'?'自动续跑等待已到 5 小时或次数上限；最近一次因原 Codex 会话被占用而未能接手。任务已暂停。':job.lastAttemptKind==='quota'?'自动续跑等待已到 5 小时或次数上限；最近一次仍遇到额度限制。任务已暂停。':'自动续跑等待已到 5 小时或次数上限，任务已暂停；请查看原会话状态。';
  const limit=job.attemptLimit||this.maxAttempts;if(this.clock()-job.createdAt>this.maxAgeMs||job.attempts>=limit){job.status='expired';this.store.save();try{await this.notify(job,expiryMessage());}catch{}return;}
  // Claim before touching the thread. A crash becomes needs_review on restart.
  const attemptStartedAt=this.clock();job.status='running';job.attempts++;this.store.save();let result;
  try{const state=await this.inspect(job);if(job.cancelRequested)result={kind:'cancelled'};else if(state.kind==='superseded')result={kind:'superseded'};else if(state.kind==='review')result={kind:'review',reason:state.reason};else if(state.kind!=='ready')result={kind:'retry'};else result=await this.dispatch(job,state);}catch{result={kind:'review',reason:'续跑状态未确认'};}
  if(job.cancelRequested&&['quota','busy','retry'].includes(result?.kind))result={kind:'cancelled'};
  if(result?.kind==='quota'){try{const reconciliation=await this.reconcileQuota(job);if(reconciliation?.kind==='same'&&reconciliation.turnId){if(job.failedTurnId!==reconciliation.turnId)delete job.reviewApprovedAt;job.failedTurnId=reconciliation.turnId;}else result={kind:'review',reason:'额度中断后的会话状态未确认，请先核对'};}catch{result={kind:'review',reason:'额度中断后的会话状态未确认，请先核对'};}}
  if(job.cancelRequested&&result?.kind==='quota')result={kind:'cancelled'};
  job.lastAttemptKind=result?.kind||'unknown';job.lastAttemptAt=attemptStartedAt;
  // Record only the classified outcome, never thread contents or diagnostics.
  // This lets a later audit distinguish repeated writer conflicts from quota.
  job.runs=[...(job.runs||[]),{at:attemptStartedAt,kind:job.lastAttemptKind,attempt:job.attempts}].slice(-12);
  if(result?.kind==='cancelled'){job.status='cancelled';}
  else if(result?.kind==='completed'){job.status='completed';}
  else if(result?.kind==='superseded'){job.status='superseded';}
  else if(result?.kind==='quota'||result?.kind==='busy'||result?.kind==='retry'){
   const nextAt=Math.max(attemptStartedAt+this.intervalMs,this.clock());if(job.attempts>=limit||nextAt>job.createdAt+this.maxAgeMs)job.status='expired';else{job.status='pending';job.nextAt=nextAt;}
  }else{job.status='needs_review';job.reason=result?.reason||'续跑结果未确认';}
  this.store.save();
  if(result?.kind==='busy'&&job.status==='pending'&&job.busyNotifiedAt===undefined)try{await this.notify(job,'原 Codex App 会话仍被占用，暂时无法从后台续跑；我会按计划继续尝试。');job.busyNotifiedAt=this.clock();this.store.save();}catch{}
  if(['completed','needs_review','expired'].includes(job.status))try{await this.notify(job,job.status==='completed'?'本次续跑已结束，请查看 Codex 会话中的实际进展。':job.status==='expired'?expiryMessage():'任务需要先核对：'+job.reason);if(job.status==='needs_review'){job.reviewNotifiedAt=this.clock();this.store.save();}}catch{}
 }
}
