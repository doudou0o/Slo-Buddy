// Only a newer authorized human mention of the triggering bot can start another round.
export function freshHumanBotRequest({messages,chatId,botId,lastAt,usedIds=[],authorize,now=Date.now()}){
 for(const m of messages||[]){
  const id=m?.sender?.id,time=Number(m?.create_time),mentions=m?.mentions||[];
  if(m?.chat_id!==chatId||m?.sender?.sender_type!=='user'||m.deleted||!m.message_id||usedIds.includes(m.message_id)||!Number.isFinite(time)||time<=0||time+60000<=lastAt||time>now+60000||typeof id!=='string'||!authorize(id))continue;
  if(!mentions.some(x=>(typeof x.id==='string'?x.id:x.id?.open_id)===botId))continue;
  return m.message_id;
 }
 return null;
}
