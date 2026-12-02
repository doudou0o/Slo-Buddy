// A legacy trigger may have failed or have an unknown delivery outcome. It
// still consumes the cooldown but must not be represented as a sent message.
export function importLegacyProactiveContacts({jobs,state,store}){
 if(!state||typeof state!=='object'||Array.isArray(state))throw Error('旧主动聊天状态无效');
 let imported=0;
 for(const job of jobs||[]){
  if(job.type!=='proactive')continue;const old=state?.[job.id];if(old===undefined)continue;if(!old||typeof old!=='object'||Array.isArray(old)||['sentAt','lastTriggeredAt'].some(k=>old[k]!==undefined&&(typeof old[k]!=='string'||!Number.isFinite(Date.parse(old[k])))))throw Error('旧主动聊天冷却状态无效');
  const sent=typeof old.sentAt==='string'&&Number.isFinite(Date.parse(old.sentAt))?old.sentAt:null;
  const trigger=typeof old.lastTriggeredAt==='string'&&Number.isFinite(Date.parse(old.lastTriggeredAt))?old.lastTriggeredAt:null;
  if(sent){const verified=old.deliveryVerified===true;store.importContact({app:job.app,chat:job.chatId},sent,'legacy:'+job.id+':'+sent,{status:verified?'sent':'unknown',origin:verified?'legacy':'legacy-unverified'});imported++;}
  if(trigger&&(!sent||Date.parse(trigger)>Date.parse(sent))){store.importContact({app:job.app,chat:job.chatId},trigger,'legacy-trigger:'+job.id+':'+trigger,{status:'unknown',origin:'legacy-trigger'});imported++;}
 }
 return imported;
}
