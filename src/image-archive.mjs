import {ensureNewFilePrivacy} from './document-privacy.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export function archiveTarget(config,appId,chatId){const rows=config.imageArchives||[],matches=rows.filter(x=>x.app===appId&&x.chatId===chatId);if(matches.length>1)throw Error('本群图片归档配置重复');const folder=matches[0]?.folderToken||'';if(folder&&rows.some(x=>(x.app!==appId||x.chatId!==chatId)&&x.folderToken===folder))throw Error('图片归档文件夹已配置给其他群');return folder;}
function keys(message){
 if(!['image','post','interactive'].includes(message.msg_type))return [];
 const found=new Set(),walk=v=>{if(!v||typeof v!=='object')return;if(v.image_key)found.add(v.image_key);if(v.img_key)found.add(v.img_key);Object.values(v).forEach(walk);};
 walk(JSON.parse(message.body?.content||'{}'));return [...found];
}
function caption(m){const found=[],walk=v=>{if(!v||typeof v!=='object')return;if(typeof v.text==='string')found.push(v.text);Object.values(v).forEach(walk);};try{walk(JSON.parse(m.body?.content||'{}'));}catch{}return found.join(' ').slice(0,800);}
export async function archiveImages({api,chatId,topicId='',pageToken=''}){
 const q=new URLSearchParams({container_id_type:topicId?'thread':'chat',container_id:topicId||chatId,sort_type:'ByCreateTimeDesc',page_size:'50',...(pageToken?{page_token:pageToken}:{})});
 const r=await api.request('/im/v1/messages?'+q),messages=(r.items||[]).filter(m=>m.chat_id===chatId&&(m.thread_id||'')===topicId);
 return {images:messages.flatMap((m,n)=>keys(m).map(image_key=>({message_id:m.message_id,image_key,created_at:m.create_time,context:messages.slice(Math.max(0,n-1),n+4).reverse().map(x=>({message_id:x.message_id,text:caption(x)}))}))),has_more:!!r.has_more,page_token:r.page_token||''};
}
export async function previewArchiveImage({api,folderToken,chatId,topicId='',messageId,imageKey='',title}){
 if(!folderToken)throw Error('当前群未配置共享图片目录');
 const name=String(title||'').normalize('NFC').replace(/[\x00-\x1f/\\:*?"<>|]/g,'_').trim().slice(0,70);
 if(!name||name==='.'||name==='..')throw Error('请提供简短图片名称');
 const response=await api.request('/im/v1/messages/'+encodeURIComponent(messageId));const message=response.items?.find(x=>x.message_id===messageId&&x.chat_id===chatId&&(x.thread_id||'')===topicId);
 if(!message)throw Error('只能保存当前会话或话题中的图片');const available=keys(message),key=imageKey||(available.length===1?available[0]:'');
 if(!available.includes(key))throw Error('请选择消息中真实存在的图片 image_key');return {messageId,imageKey:key,title:name,folderToken};
}
export async function saveArchiveImage({api,root,appId,sourceId,folderToken,chatId,topicId='',messageId,imageKey,title,authorize=()=>{}}){
 if(!folderToken)throw Error('当前群未配置共享图片目录');
 if(!appId||!sourceId)throw Error('缺少请求来源，不能安全归档图片');
 const name=String(title||'').normalize('NFC').replace(/[\x00-\x1f/\\:*?"<>|]/g,'_').trim().slice(0,70);
 if(!name||name==='.'||name==='..')throw Error('请提供简短图片名称');
 const r=await api.request('/im/v1/messages/'+encodeURIComponent(messageId)),m=r.items?.find(x=>x.message_id===messageId);
 if(!m||m.chat_id!==chatId||(m.thread_id||'')!==topicId)throw Error('只能保存当前会话或话题中的图片');
 const available=keys(m),key=imageKey||(available.length===1?available[0]:'');
 if(!available.includes(key))throw Error('请选择消息中真实存在的图片 image_key');
 const bytes=await api.request('/im/v1/messages/'+encodeURIComponent(messageId)+'/resources/'+encodeURIComponent(key)+'?type=image',{binary:true});
 const ext=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes[0]===255&&bytes[1]===216?'jpg':bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':'';
 if(!ext)throw Error('下载内容不是支持的图片格式');
 const date=new Date(Number(m.create_time));if(!Number.isFinite(date.getTime()))throw Error('图片消息日期无效');
 const filename=date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})+'_'+name.replace(/\.(png|jpe?g|webp)$/i,'')+'.'+ext;
 const dir=path.join(root,'artifacts','saved-group-images');fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(dir,crypto.randomUUID()+'-'+filename),bytes,{mode:0o600});
 const form=new FormData();for(const [k,v]of Object.entries({file_name:filename,parent_type:'explorer',parent_node:folderToken,size:String(bytes.length)}))form.set(k,v);form.set('file',new Blob([bytes]),filename);
 authorize();
 const journalDir=path.join(root,'.private','image-archive-intents');fs.mkdirSync(journalDir,{recursive:true,mode:0o700});
 const operation=crypto.createHash('sha256').update(JSON.stringify([appId,chatId,topicId,sourceId,messageId,key])).digest('hex'),journal=path.join(journalDir,operation+'.json');
 try{fs.writeFileSync(journal,JSON.stringify({status:'started',at:new Date().toISOString()}),{flag:'wx',mode:0o600})}catch(error){if(error.code==='EEXIST')throw Error('此图片归档已执行或状态不明，请先核对，勿重复上传');throw error}
 try{const uploaded=await api.request('/drive/v1/files/upload_all',{method:'POST',body:form});if(!uploaded.file_token)throw Error('上传未返回文件标识');fs.writeFileSync(journal,JSON.stringify({status:'privacy_pending',file_token:uploaded.file_token,filename}),{mode:0o600});await ensureNewFilePrivacy(api,uploaded.file_token);fs.writeFileSync(journal,JSON.stringify({status:'completed',file_token:uploaded.file_token,filename,privacy:'closed'}),{mode:0o600});return {saved:true,filename,file_token:uploaded.file_token,privacy:'closed',folder_url:'https://www.feishu.cn/drive/folder/'+folderToken};}catch(error){throw Error('图片上传或分享权限状态未确认，请先核对，勿重复上传',{cause:error});}
}
