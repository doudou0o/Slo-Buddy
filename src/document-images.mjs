// Group uploads are sourced from Feishu messages, never arbitrary local paths.
export function messageImageKeys(message) {
 let body;try{body=JSON.parse(message.body?.content||'{}')}catch{return []}
 if(message.msg_type==='image')return body.image_key?[body.image_key]:[];
 if(message.msg_type!=='post')return [];
 const keys=new Set();const walk=value=>{if(!value||typeof value!=='object')return;if(value.tag==='img'&&typeof value.image_key==='string')keys.add(value.image_key);for(const child of Object.values(value))walk(child);};walk(body);return [...keys];
}
export async function insertMessageImage({api,document,messageId,imageKey,chatId,topicId=''}) {
 const data=await api.request('/im/v1/messages/'+encodeURIComponent(messageId));
 const message=data.items?.find(x=>x.message_id===messageId);
 if(!message||message.chat_id!==chatId)throw Error('只能插入当前会话中的图片');
 if((message.thread_id||'')!==topicId)throw Error('只能插入当前话题中的图片');
 const keys=messageImageKeys(message);
 const key=imageKey||(keys.length===1?keys[0]:'');
 if(!key||!keys.includes(key))throw Error('请选择该消息中确实存在的图片 image_key');
 const downloaded=await api.downloadMessage({message_id:messageId,chat_id:chatId,message_type:'image',content:JSON.stringify({image_key:key})});
 return api.insertImage(document,downloaded.images[0]);
}
export async function listConversationImages({api,chatId,topicId='',pageToken=''}) {
 const query=new URLSearchParams({container_id_type:topicId?'thread':'chat',container_id:topicId||chatId,sort_type:'ByCreateTimeDesc',page_size:'50',...(pageToken?{page_token:pageToken}:{})});
 const data=await api.request('/im/v1/messages?'+query);
 return {images:(data.items||[]).filter(m=>m.chat_id===chatId&&(m.thread_id||'')===topicId).flatMap(m=>messageImageKeys(m).map(image_key=>({message_id:m.message_id,image_key,created_at:m.create_time}))),has_more:!!data.has_more,page_token:data.page_token||''};
}

// Read only images proven to belong to the current group and topic.
export async function readConversationImage({api,chatId,topicId='',messageId,imageKey='',verify=()=>{}}){
 await verify();const data=await api.request('/im/v1/messages/'+encodeURIComponent(messageId));await verify();
 const message=data.items?.find(x=>x.message_id===messageId&&x.chat_id===chatId&&(x.thread_id||'')===topicId);if(!message)throw Error('图片不属于当前群或话题');
 const keys=messageImageKeys(message),key=imageKey||(keys.length===1?keys[0]:'');if(!key||!keys.includes(key))throw Error('图片标识不属于该消息');
 const bytes=await api.request('/im/v1/messages/'+encodeURIComponent(messageId)+'/resources/'+encodeURIComponent(key)+'?type=image',{binary:true});await verify();
 if(!Buffer.isBuffer(bytes)||bytes.length>10000000)throw Error('图片过大或格式无效');const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':bytes[0]===255&&bytes[1]===216?'image/jpeg':bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':'';if(!mime)throw Error('图片格式不支持');return {mimeType:mime,data:bytes.toString('base64')};
}
