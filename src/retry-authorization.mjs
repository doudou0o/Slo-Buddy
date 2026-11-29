// Recheck the original sender and scope against live pairing and group policy.
export function authorizeRetry(event,bot,store){
 const m=event?.message,sender=event?.sender,id=sender?.sender_id?.open_id;
 if(!m?.message_id||!m.chat_id||!id||sender.sender_type!=='user')return false;
 const owner=(bot.allowedUsers.length?bot.allowedUsers:store.data.users).includes(id);
 if(m.chat_type==='p2p')return owner;
 if(m.chat_type!=='group'||!store.data.groups?.includes(m.chat_id))return false;
 return owner||Boolean(bot.groupAccess({chatId:m.chat_id,senderId:id,senderType:'user',owner:false}));
}
