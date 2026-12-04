import {authorizeTool} from './tool-authorization.mjs';
import {policyFor,checkDocument} from './policy.mjs';
import {documentId} from './feishu.mjs';
import {resolveGroupFolder,verifyFolderDocument} from './folder-documents.mjs';
import {requireDocumentPrivate} from './document-privacy.mjs';

// Resolve a direct document grant or a live direct child of the group's default folder.
export async function reviewDocumentTarget(loadConfig,ctx,document,api){
 const config=loadConfig(),{app,chat}=ctx.scope,id=documentId(document),policy=policyFor(config,'group',{appId:app,chatId:chat});
 authorizeTool(config,{appId:app,chatId:chat,chatType:'group',senderId:ctx.senderId,senderType:'user',owner:true,scheduled:false},'append_document');
 try{return checkDocument(policy,id,true)}catch(error){
  if(!api||!policy.folderDocumentWrite)throw error;
  const folder=resolveGroupFolder(config,app,chat);
  await verifyFolderDocument({api,policy,folder,document:id,write:true});
  const current=loadConfig(),fresh=policyFor(current,'group',{appId:app,chatId:chat});
  authorizeTool(current,{appId:app,chatId:chat,chatType:'group',senderId:ctx.senderId,senderType:'user',owner:true,scheduled:false},'append_folder_document');
  if(resolveGroupFolder(current,app,chat)!==folder||!fresh.folderDocumentWrite||!fresh.allowedFolders.includes(folder))throw Error('文件夹授权或默认位置已变化');
  return id;
 }
}
export async function appendReviewedDocument({api,loadConfig,ctx,document,content,stillAuthorized=()=>true}){
 const check=async()=>{if(!stillAuthorized())throw Error('群或本人授权已变化');if(await reviewDocumentTarget(loadConfig,ctx,document,api)!==document||!stillAuthorized())throw Error('文档授权已变化')};
 await check();await requireDocumentPrivate(api,document);await check();
 await api.readDocument(document);await check();await requireDocumentPrivate(api,document);await check();
 const result=await api.appendDocument(document,content),lines=content.split('\n'),ids=result?.block_ids;
 if(!Array.isArray(ids)||ids.length!==lines.length||new Set(ids).size!==ids.length)throw Error('文档追加回执不完整');
 await check();
 for(let i=0;i<ids.length;i++){
  const response=await api.request('/docx/v1/documents/'+encodeURIComponent(document)+'/blocks/'+encodeURIComponent(ids[i])),block=response?.block,elements=block?.text?.elements;
  if(block?.block_id!==ids[i]||block?.parent_id!==document||block?.block_type!==2||!Array.isArray(elements)||elements.some(e=>typeof e?.text_run?.content!=='string')||elements.map(e=>e.text_run.content).join('')!==(lines[i]||' '))throw Error('文档追加回读不一致');
 }
 return {verified:true};
}

// A reviewed image can only originate in the same group and topic as the request.
export async function previewReviewedDocumentImage({api,loadConfig,ctx,spec,stillAuthorized=()=>true}){
 if(!stillAuthorized())throw Error('群或本人授权已变化');
 const {messageImageKeys}=await import('./document-images.mjs');
 const document=await reviewDocumentTarget(loadConfig,ctx,spec.document,api);
 const data=await api.request('/im/v1/messages/'+encodeURIComponent(spec.messageId));
 const message=data.items?.find(m=>m.message_id===spec.messageId&&m.chat_id===ctx.scope.chat&&(m.thread_id||'')===(ctx.scope.topic||''));
 if(!message)throw Error('图片不属于当前群或话题');const keys=messageImageKeys(message),imageKey=spec.imageKey||(keys.length===1?keys[0]:'');
 if(!imageKey||!keys.includes(imageKey))throw Error('请选择该消息中存在的图片');
 if(!stillAuthorized()||await reviewDocumentTarget(loadConfig,ctx,document,api)!==document)throw Error('群或文档授权已变化');
 return {document,messageId:spec.messageId,imageKey};
}
export async function insertReviewedDocumentImage({api,loadConfig,ctx,spec,stillAuthorized=()=>true,onReceipt=()=>{}}){
 const check=async()=>{const target=await previewReviewedDocumentImage({api,loadConfig,ctx,spec,stillAuthorized});if(JSON.stringify(target)!==JSON.stringify(spec))throw Error('图片或文档目标已变化')};
 await check();await requireDocumentPrivate(api,spec.document);await api.readDocument(spec.document);await check();
 const downloaded=await api.downloadMessage({message_id:spec.messageId,chat_id:ctx.scope.chat,message_type:'image',content:JSON.stringify({image_key:spec.imageKey})});
 if(!downloaded.images?.[0])throw Error('图片下载失败');await check();await requireDocumentPrivate(api,spec.document);await check();
 const receipt=await api.insertImage(spec.document,downloaded.images[0]);if(!receipt?.block_id||!receipt?.file_token)throw Error('图片插入回执不完整');onReceipt({blockId:receipt.block_id,fileToken:receipt.file_token});
 const result=await api.request('/docx/v1/documents/'+encodeURIComponent(spec.document)+'/blocks/'+encodeURIComponent(receipt.block_id));const block=result?.block;
 if(block?.block_id!==receipt.block_id||block?.parent_id!==spec.document||block?.block_type!==27||block?.image?.token!==receipt.file_token)throw Error('插图回读未确认');
 return {verified:true,blockId:receipt.block_id};
}
