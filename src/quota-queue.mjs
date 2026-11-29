// Durable, bounded retries only for turns which have not started tools/actions.
export class QuotaQueue {
 constructor({store,dispatch,notify=async()=>{},clock=Date.now,intervalMs=30*60*1000,maxAttempts=10,maxAgeMs=5*3600000}){Object.assign(this,{store,dispatch,notify,clock,intervalMs,maxAttempts,maxAgeMs});this.inFlightKeys=new Set();store.data.quotaRetries??={};for(const task of Object.values(store.data.quotaRetries)){if(task.status==='running'||(task.status==='pending'&&task.queueVersion!==1))task.status='interrupted';}store.save();}
 enqueue(event,key){const id=event.message.message_id,all=this.store.data.quotaRetries;if(all[id])return false;all[id]={event,key,status:'pending',queueVersion:1,attempts:0,nextAt:this.clock()+this.intervalMs,createdAt:this.clock()};this.store.save();return true;}
 hold(event,key){const id=event.message.message_id,all=this.store.data.quotaRetries;if(!all[id])all[id]={event,key,status:'needs_review',attempts:0,createdAt:this.clock()};this.store.save();}
 reviewNeeded(key){return Object.values(this.store.data.quotaRetries).filter(t=>t.key===key&&['needs_review','interrupted'].includes(t.status)).length;}
 listAllReview(ownerId){return Object.values(this.store.data.quotaRetries).filter(t=>!ownerId||t.event?.sender?.sender_id?.open_id===ownerId).filter(t=>['needs_review','interrupted'].includes(t.status)).map(t=>{let text='';try{text=JSON.parse(t.event?.message?.content||'{}').text||''}catch{}text=String(text||'[附件或无文字消息]');if(/\bsk-[A-Za-z0-9_-]{8,}|\b(?:api[_-]?key|authorization|token|password|secret)\s*[:=]|\bbearer\s+[A-Za-z0-9._~-]{8,}/i.test(text))text='[内容含敏感信息，请在原会话核对]';return {source:'飞书',summary:text.slice(0,160),status:t.status,reason:'任务执行状态或已产生的操作需要先核对'};});}
 approveReviewed({all=false,ownerId}={}){const candidates=Object.values(this.store.data.quotaRetries).filter(t=>!ownerId||t.event?.sender?.sender_id?.open_id===ownerId).filter(t=>t.status==='needs_review'&&t.event?.message?.message_id);if(!all&&candidates.length>1)throw Error('有多项飞书待核对任务，请明确是否全部继续');let approved=0;for(const task of candidates){task.status='pending';task.queueVersion=1;task.attempts=0;task.createdAt=this.clock();task.nextAt=task.createdAt+this.intervalMs;task.event.quotaReviewApproved=true;approved++;}if(approved)this.store.save();return {approved,unavailable:Object.values(this.store.data.quotaRetries).filter(t=>(!ownerId||t.event?.sender?.sender_id?.open_id===ownerId)&&t.status==='interrupted').length};}
 cancel(key){let count=0;for(const task of Object.values(this.store.data.quotaRetries))if(task.key===key&&['pending','needs_review','interrupted'].includes(task.status)){task.status='cancelled';count++}if(count)this.store.save();return count;}
 pending(key){return Object.values(this.store.data.quotaRetries).filter(t=>t.key===key&&t.status==='pending').length;}
 restartSafe({messageIds=null,excludeMessageId='',immediate=false}={}){let restarted=0,pending=0,review=0,ready=0;const selected=messageIds?new Set(messageIds):null;for(const task of Object.values(this.store.data.quotaRetries)){const id=task.event?.message?.message_id;if(!id||id===excludeMessageId||(selected&&!selected.has(id)))continue;if(task.status==='pending'){pending++;if(immediate&&task.nextAt>this.clock()){task.nextAt=this.clock();if(task.attempts===0&&!task.initialImmediate){task.attemptLimit=(task.attemptLimit||this.maxAttempts)+1;task.initialImmediate=true;}ready++;}continue;}if(['needs_review','interrupted'].includes(task.status)){review++;continue;}if(['expired','exhausted'].includes(task.status)){task.status='pending';task.queueVersion=1;task.attempts=0;task.createdAt=this.clock();task.nextAt=task.createdAt+(immediate?0:this.intervalMs);task.attemptLimit=this.maxAttempts+(immediate?1:0);task.initialImmediate=immediate;restarted++;}}if(restarted||ready)this.store.save();return ready?{restarted,pending,review,ready}:{restarted,pending,review};}
 async tick(){await Promise.all([...Object.values(this.store.data.quotaRetries).map(task=>this.process(task)),this.afterTick?.()]);}
 async process(task){
  if(task.status!=='pending')return;
  if(this.clock()-task.createdAt>this.maxAgeMs){task.status='expired';this.store.save();try{await this.notify(task.event,'这项任务等待额度已超过 5 小时，我先暂停；如果还需要，请重新告诉我。')}catch{}return;}
  if(task.nextAt>this.clock())return;
  if(this.inFlightKeys.has(task.key)){task.nextAt=this.clock()+60000;this.store.save();return;}
  this.inFlightKeys.add(task.key);const attemptStartedAt=this.clock();task.status='running';task.attempts++;this.store.save();
  try{
   let outcome;try{outcome=await this.dispatch(task.event,task.key)}catch{outcome={needs_review:true}}
   if(outcome?.needs_review){task.status='needs_review';}
   else if(outcome?.busy){task.status='pending';task.attempts--;task.nextAt=this.clock()+60000;}
   else if((outcome?.quota||outcome?.retryable)&&!outcome?.risk&&task.attempts<(task.attemptLimit||this.maxAttempts)&&Math.max(attemptStartedAt+this.intervalMs,this.clock())<=task.createdAt+this.maxAgeMs){task.status='pending';task.nextAt=Math.max(attemptStartedAt+this.intervalMs,this.clock());}
   else if((outcome?.quota||outcome?.retryable)&&outcome?.risk){task.status='needs_review';}
   else if(outcome?.quota||outcome?.retryable){task.status='exhausted';this.store.save();try{await this.notify(task.event,'自动续跑已达到 5 小时或重试次数上限，这项任务已暂停；如果还需要，请重新告诉我。')}catch{}}
   else task.status=outcome?.failed?'failed':'completed';
   task.runs=[...(task.runs||[]),{at:this.clock(),status:task.status,attempt:task.attempts}].slice(-16);this.store.save();
  }finally{this.inFlightKeys.delete(task.key);}
 }

 start(){if(!this.timer){for(const task of Object.values(this.store.data.quotaRetries))if(task.status==='interrupted'&&!task.interruptionNotified){task.interruptionNotified=true;this.store.save();void this.notify(task.event,'之前等待额度恢复的任务在服务重启时被中断；为避免重复操作，我先暂停，请你确认后再继续。').catch(()=>{});}this.timer=setInterval(()=>void this.tick().catch(()=>{}),60000);this.timer.unref?.();void this.tick().catch(()=>{});}}
 stop(){clearInterval(this.timer);this.timer=null;}
}
