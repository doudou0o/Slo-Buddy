import {verifiedMessageReceipt} from './message-delivery.mjs';
// Verification failure must never turn a successful write into a retryable write failure.
export async function executeTaskTool({name,args,run,api,record=async()=>{},id,deliveryScope}){
 await record({id,name,status:'started'});
 let result;
 try{result=await run(args);}catch(error){try{await record({id,name,status:'failed'});}catch{}throw error;}
 let verification=['verified','unverified'].includes(result?.verification)?result.verification:'not_checked';
 if(['create_document','append_document','send_attachment'].includes(name)){
  verification='unverified';
  try{
   if(name==='create_document'&&result.privacy==='closed'){const doc=await api.readDocument(result.document_id);if(doc.document_id===result.document_id)verification='verified';}
   if(name==='append_document'){
    const doc=await api.readDocument(args.document),lines=typeof args.text==='string'?args.text.split('\n'):[],ids=result.block_ids;
    if(lines.length&&Array.isArray(ids)&&ids.length===lines.length&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id))){
     let matches=true;for(let i=0;i<ids.length;i++){const response=await api.request('/docx/v1/documents/'+encodeURIComponent(doc.document_id)+'/blocks/'+encodeURIComponent(ids[i])),block=response?.block;const elements=block?.text?.elements;if(block?.block_id!==ids[i]||block?.parent_id!==doc.document_id||block?.block_type!==2||!Array.isArray(elements)||elements.some(e=>typeof e?.text_run?.content!=='string')||elements.map(e=>e.text_run.content).join('')!==(lines[i]||' ')){matches=false;break;}}
     if(matches)verification='verified';
    }
   }
   if(name==='send_attachment'&&deliveryScope?.chatId&&deliveryScope?.senderApp&&result.message_id){const image=args.as_image===true,key=image?result.image_key:result.file_key;if(typeof key==='string'&&key){const d=await api.request('/im/v1/messages/'+encodeURIComponent(result.message_id));if(verifiedMessageReceipt(d,{messageId:result.message_id,chatId:deliveryScope.chatId,threadId:deliveryScope.threadId||'',senderApp:deliveryScope.senderApp,msgType:image?'image':'file',...(image?{imageKey:key}:{fileKey:key})}))verification='verified';}}
  }catch{/* Preserve the successful write receipt; do not repeat the action. */}
 }
 // After a successful side effect, returning its receipt takes priority over telemetry availability.
 try{await record({id,name,status:'succeeded',refs:Object.fromEntries(['document_id','message_id','block_id'].filter(k=>typeof result?.[k]==='string').map(k=>[k,result[k]])),verification});}catch{}
 return verification==='not_checked'?result:{...result,verification};
}
