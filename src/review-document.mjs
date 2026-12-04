import {authorizeTool} from './tool-authorization.mjs';
import {policyFor,checkDocument} from './policy.mjs';
import {requireDocumentPrivate} from './document-privacy.mjs';

// All checks use live group configuration; a preview does not grant future access.
export function reviewDocumentTarget(loadConfig,ctx,document){
 const config=loadConfig(),{app,chat}=ctx.scope;
 authorizeTool(config,{appId:app,chatId:chat,chatType:'group',senderId:ctx.senderId,senderType:'user',owner:true,scheduled:false},'append_document');
 return checkDocument(policyFor(config,'group',{appId:app,chatId:chat}),document,true);
}
export async function appendReviewedDocument({api,loadConfig,ctx,document,content,stillAuthorized=()=>true}){
 const check=()=>{if(!stillAuthorized())throw Error('群或本人授权已变化');if(reviewDocumentTarget(loadConfig,ctx,document)!==document)throw Error('文档授权已变化')};
 check();await requireDocumentPrivate(api,document);check();
 await api.readDocument(document);check();await requireDocumentPrivate(api,document);check();
 const result=await api.appendDocument(document,content),lines=content.split('\n'),ids=result?.block_ids;
 if(!Array.isArray(ids)||ids.length!==lines.length||new Set(ids).size!==ids.length)throw Error('文档追加回执不完整');
 for(let i=0;i<ids.length;i++){
  check();const response=await api.request('/docx/v1/documents/'+encodeURIComponent(document)+'/blocks/'+encodeURIComponent(ids[i])),block=response?.block,elements=block?.text?.elements;
  if(block?.block_id!==ids[i]||block?.parent_id!==document||block?.block_type!==2||!Array.isArray(elements)||elements.some(e=>typeof e?.text_run?.content!=='string')||elements.map(e=>e.text_run.content).join('')!==(lines[i]||' '))throw Error('文档追加回读不一致');
 }
 return {verified:true};
}
