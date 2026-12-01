import crypto from 'node:crypto';
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unsafe=text=>/\bsk-[A-Za-z0-9_-]{8,}\b|\b(?:api[_-]?key|authorization|token|password|secret|database_url)\s*[:=]|\bbearer\s+[A-Za-z0-9._~-]{8,}|<\/?at\b/i.test(text);
const fingerprint=d=>digest([d.id,d.app,d.owner,d.privateChat,d.group,d.topic,d.sourceId,d.content,d.createdAt,d.provenance||null,...(d.kind==='image'?[d.kind,d.imageFile,d.imageSha256]:d.kind==='schedule'?[d.kind,d.schedule,d.schedulePreview]:[])]);

// One app-local queue. Network effects are recorded before attempting delivery;
// a crash or unverifiable receipt always requires manual reconciliation.
export function createGroupReviewQueue({store,app,privateChatFor,authorizeGroup,authorizeProvenance=()=>false,authorizeImage=()=>false,sendPrivate,sendGroup,inspectImage,sendPrivateImage,sendGroupImage,previewSchedule,commitSchedule,groupLabelFor=group=>group,now=Date.now}){
 store.data.groupReviews??={};for(const d of Object.values(store.data.groupReviews))if(['preview_sending','sending'].includes(d.status))d.status='uncertain';store.save();
 const reviews=()=>store.data.groupReviews;
 const groupOwner=ctx=>ctx?.scope?.app===app&&ctx.scope.type==='group'&&ctx.owner===true&&ctx.senderType==='user'&&typeof ctx.senderId==='string'&&Boolean(ctx.sourceId)&&authorizeGroup(ctx)===true;
 const privateOwner=ctx=>ctx?.scope?.app===app&&ctx.scope.type==='private'&&ctx.owner===true&&ctx.senderType==='user'&&typeof ctx.senderId==='string'&&privateChatFor(ctx.senderId)===ctx.scope.chat;
 function validateDraft(d){if(!d||d.fingerprint!==fingerprint(d))throw Error('审核稿或目标已变化，请重新提交');}
 return {
  async listTargets(ctx,{stillValid=()=>true}={}){
   if(!privateOwner(ctx)||ctx.scheduled||!ctx.sourceId)throw Error('仅本人私聊可查看目标群');
   const makeContext=chat=>({scope:{app,chat,type:'group',topic:''},owner:true,senderType:'user',senderId:ctx.senderId,sourceId:ctx.sourceId});
   const ids=(store.data.groups||[]).filter(id=>groupOwner(makeContext(id)));
   const groups=await Promise.all(ids.map(async id=>{let name;try{name=await groupLabelFor(id)}catch{}return {id,name:String(name||id).replace(/[<>\r\n]/g,' ').slice(0,100)};}));
   if(!stillValid()||!privateOwner(ctx))throw Error('本人私聊授权或请求已变化');
   return {groups:groups.filter(g=>groupOwner(makeContext(g.id)))};
  },
  async prepareFromPrivate(ctx,{group,content,stillValid=()=>true}){
   if(!privateOwner(ctx)||ctx.scheduled||!ctx.sourceId)throw Error('仅本人私聊可提交群消息审核');
   if(typeof group!=='string'||!group||!Array.isArray(store.data.groups)||!store.data.groups.includes(group))throw Error('目标群未登记');
   const request=String(ctx.originalText||'');let label;try{label=await groupLabelFor(group)}catch{}label=String(label||'').trim();
   const explicitId=/^oc_[A-Za-z0-9]+$/.test(group)&&request.includes(group);
   if(!label||(!request.includes(label)&&!explicitId)||!/(发|发送|转告|告诉)/.test(request)||/(不要发|别发|不发送|暂不发)/.test(request))throw Error('请明确指定目标群并要求发送');
   if(!explicitId){const labels=await Promise.all(store.data.groups.map(async id=>{try{return String(await groupLabelFor(id)||'').trim()}catch{return ''}}));if(labels.some(x=>!x)||labels.filter(x=>request.includes(x)).length!==1||labels.filter(x=>x===label).length!==1)throw Error('群名称不明确，请使用群标识');}
   const asksDraft=/(整理|总结|概括|提炼|润色|改写|写一|生成)/.test(request);
   if(typeof content!=='string'||!content.trim()||(!request.includes(content)&&!asksDraft))throw Error('请明确提供要发送的原文或要求整理草稿');
   if(!privateOwner(ctx)||!stillValid())throw Error('本人私聊授权或请求已变化');
   return this.prepare({scope:{app,chat:group,type:'group',topic:''},owner:true,senderType:'user',senderId:ctx.senderId,sourceId:ctx.sourceId},{content,stillValid});
  },
  async prepareImage(ctx,{file,stillValid=()=>true}){
   if(!groupOwner(ctx)||!stillValid()||authorizeImage(ctx)!==true||typeof inspectImage!=='function'||typeof sendPrivateImage!=='function'||typeof sendGroupImage!=='function')throw Error('图片审核未就绪或群授权已变化');
   const privateChat=privateChatFor(ctx.senderId);if(!privateChat)throw Error('尚无已验证的本人私聊');const image=inspectImage(file);
   const id=digest([app,ctx.scope.chat,ctx.scope.topic||'',ctx.sourceId]).slice(0,16).toUpperCase(),all=reviews();if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');
   let label;try{label=await groupLabelFor(ctx.scope.chat)}catch{}label=String(label||ctx.scope.chat).replace(/[<>\r\n]/g,' ').slice(0,100);
   if(!stillValid()||!groupOwner(ctx)||authorizeImage(ctx)!==true||privateChatFor(ctx.senderId)!==privateChat||inspectImage(file).sha256!==image.sha256)throw Error('群授权或图片已变化');if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');
   const d={id,kind:'image',app,owner:ctx.senderId,privateChat,group:ctx.scope.chat,topic:ctx.scope.topic||'',sourceId:ctx.sourceId,content:'',createdAt:now(),status:'preview_sending',imageFile:image.file,imageSha256:image.sha256};d.fingerprint=fingerprint(d);all[id]=d;store.save();
   try{const notice=await sendPrivate(privateChat,`待审核群图片 · 目标：${label}（审核编号 ${id}），图片见下一条。确认发送 ${id}；取消审核 ${id}`,id);if(!notice?.message_id||notice.deliveryVerified!==true)throw Error();if(!stillValid()||!groupOwner(ctx)||authorizeImage(ctx)!==true||privateChatFor(ctx.senderId)!==privateChat||inspectImage(file).sha256!==image.sha256)throw Error();const receipt=await sendPrivateImage(privateChat,image.file,id,{expectedSha256:image.sha256});validateDraft(reviews()[id]);if(!receipt?.message_id||receipt.deliveryVerified!==true||inspectImage(file).sha256!==image.sha256)throw Error();reviews()[id].status='pending';store.save();return {reviewPending:true,id};}catch{reviews()[id].status='uncertain';store.save();throw Error('私聊图片预览状态未确认，请先核对，勿重复提交');}
  },
  async prepareSchedule(ctx,{schedule,stillValid=()=>true}){
   if(!groupOwner(ctx)||!stillValid()||typeof previewSchedule!=='function'||typeof commitSchedule!=='function')throw Error('任务审核未就绪或群授权已变化');
   if(!schedule||schedule.type!=='message'||unsafe(JSON.stringify(schedule)))throw Error('仅支持审核不含凭证的固定文字任务');
   const spec=structuredClone(schedule),preview=previewSchedule(ctx,spec),privateChat=privateChatFor(ctx.senderId);if(!privateChat)throw Error('尚无已验证的本人私聊');
   const id=digest([app,ctx.scope.chat,ctx.scope.topic||'',ctx.sourceId]).slice(0,16).toUpperCase(),all=reviews();if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');
   let label;try{label=await groupLabelFor(ctx.scope.chat)}catch{}label=String(label||ctx.scope.chat).replace(/[<>\r\n]/g,' ').slice(0,100);
   if(!stillValid()||!groupOwner(ctx)||privateChatFor(ctx.senderId)!==privateChat)throw Error('群或本人授权已变化');if(digest(previewSchedule(ctx,spec))!==digest(preview))throw Error('定时任务或下次执行时间已变化，请重新审核');if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');
   const d={id,kind:'schedule',app,owner:ctx.senderId,privateChat,group:ctx.scope.chat,topic:ctx.scope.topic||'',sourceId:ctx.sourceId,content:'',createdAt:now(),status:'preview_sending',schedule:spec,schedulePreview:preview};d.fingerprint=fingerprint(d);all[id]=d;store.save();
   try{const receipt=await sendPrivate(privateChat,`待审核群定时消息 · 目标：${label}（审核编号 ${id}）\n任务详情：${JSON.stringify(preview)}\n确认创建 ${id}；取消审核 ${id}`,id);validateDraft(reviews()[id]);if(!receipt?.message_id||receipt.deliveryVerified!==true)throw Error();reviews()[id].status='pending';store.save();return {reviewPending:true,id};}catch{reviews()[id].status='uncertain';store.save();throw Error('私聊任务预览状态未确认，请先核对，勿重复提交');}
  },
  async prepare(ctx,{content,provenance=null,stillValid=()=>true}){
   if(!groupOwner(ctx))throw Error('仅已授权的群所有者可以提交审核');if(typeof content!=='string'||!content.trim()||content.length>12000||unsafe(content))throw Error('审核内容无效或疑似含凭证');const privateChat=privateChatFor(ctx.senderId);if(!privateChat)throw Error('尚无已验证的本人私聊，请先通过此应用发送一条私聊消息');
   if(provenance!==null&&(!provenance||typeof provenance.name!=='string'||!/^[a-f0-9]{64}$/.test(provenance.version||'')||authorizeProvenance({group:ctx.scope.chat,provenance})!==true))throw Error('本人资料授权已变化');
   const id=digest([app,ctx.scope.chat,ctx.scope.topic||'',ctx.sourceId]).slice(0,16).toUpperCase(),all=reviews();if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');
   let resolvedLabel;try{resolvedLabel=await groupLabelFor(ctx.scope.chat)}catch{}const groupLabel=String(resolvedLabel||ctx.scope.chat).replace(/[<>\r\n]/g,' ').slice(0,100);if(!stillValid()||!groupOwner(ctx)||privateChatFor(ctx.senderId)!==privateChat||(provenance&&authorizeProvenance({group:ctx.scope.chat,provenance})!==true))throw Error('群或本人资料授权已变化');if(Object.hasOwn(all,id))throw Error('此请求已处理或状态未确认，请勿重复提交');const d={id,app,owner:ctx.senderId,privateChat,group:ctx.scope.chat,topic:ctx.scope.topic||'',sourceId:ctx.sourceId,content,createdAt:now(),status:'preview_sending',provenance};d.fingerprint=fingerprint(d);all[id]=d;store.save();
   try{const receipt=await sendPrivate(privateChat,`待审核的群消息 · 目标：${groupLabel}（群标识 ${String(ctx.scope.chat).replace(/[<>\r\n]/g,' ')}；审核编号 ${id}）：\n\n${content}\n\n如确认发送，请回复：确认发送 ${id}\n如不发送，请回复：取消审核 ${id}`,id);validateDraft(reviews()[id]);if(!receipt?.message_id||receipt.deliveryVerified!==true)throw Error('预览回执未验证');reviews()[id].status='pending';store.save();return {reviewPending:true,id};}catch{reviews()[id].status='uncertain';store.save();throw Error('私聊审核稿发送状态未确认，请先核对，勿重复提交');}
  },
  list(ctx){if(!privateOwner(ctx))throw Error('仅本人私聊可查看审核');return Object.values(reviews()).filter(d=>d.app===app&&d.owner===ctx.senderId&&d.privateChat===ctx.scope.chat&&d.status==='pending'&&now()-d.createdAt<=86400000).map(d=>({id:d.id,group:d.group,createdAt:d.createdAt}));},
  async listPendingDetailed(ctx,{stillValid=()=>true}={}){if(!privateOwner(ctx))throw Error('仅本人私聊可查看审核');const visible=()=>Object.values(reviews()).filter(d=>d.app===app&&d.owner===ctx.senderId&&d.privateChat===ctx.scope.chat&&((d.status==='pending'&&now()-d.createdAt<=86400000)||d.status==='uncertain'));const entries=visible(),details=await Promise.all(entries.map(async d=>{let label;try{label=await groupLabelFor(d.group)}catch{}return {id:d.id,group:String(label||d.group).replace(/[<>\r\n]/g,' ').slice(0,100),kind:d.kind||'text',status:d.status,createdAt:d.createdAt};}));if(!stillValid()||!privateOwner(ctx))throw Error('本人私聊授权或请求已变化');const current=new Map(visible().map(d=>[d.id,d.status]));return details.filter(e=>current.get(e.id)===e.status);},
  cancel(ctx,id){if(!privateOwner(ctx)||String(ctx.originalText||'').trim()!=='取消审核 '+id)throw Error('请由本人在私聊明确取消审核编号');const d=reviews()[id];if(!d||d.app!==app||d.owner!==ctx.senderId||d.privateChat!==ctx.scope.chat||d.status!=='pending')throw Error('审核稿不存在、已处理或状态不明');d.status='cancelled';store.save();return {cancelled:true,id};},
  acknowledgeUncertain(ctx,id){if(!privateOwner(ctx)||String(ctx.originalText||'').trim()!=='已核对 '+id)throw Error('请由本人在私聊明确说明已核对编号');const d=reviews()[id];if(!d||d.app!==app||d.owner!==ctx.senderId||d.privateChat!==ctx.scope.chat||d.status!=='uncertain')throw Error('没有找到状态不明的审核记录');d.status='acknowledged';store.save();return {acknowledged:true,id};},
  async approve(ctx,id){
   if(!privateOwner(ctx))throw Error('仅本人私聊可确认审核');const d=reviews()[id];if(!d||d.app!==app||d.owner!==ctx.senderId||d.privateChat!==ctx.scope.chat||d.status!=='pending')throw Error('审核稿不存在、已处理或状态不明');validateDraft(d);if(now()-d.createdAt>86400000)throw Error('审核稿已过期');if(String(ctx.originalText||'').trim()!==(d.kind==='schedule'?'确认创建 ':'确认发送 ')+id)throw Error('请在本人私聊明确确认审核编号');
   if(!groupOwner({scope:{app,chat:d.group,type:'group',topic:d.topic},owner:true,senderType:'user',senderId:d.owner,sourceId:d.sourceId}))throw Error('目标群或所有者授权已变化');if(d.provenance&&authorizeProvenance(d)!==true)throw Error('本人资料授权或内容已变化，请重新审核');if(d.kind==='schedule'&&(typeof previewSchedule!=='function'||digest(previewSchedule({scope:{app,chat:d.group,type:'group',topic:d.topic},owner:true,senderType:'user',senderId:d.owner,sourceId:d.sourceId},d.schedule))!==digest(d.schedulePreview)))throw Error('定时任务或下次执行时间已变化，请重新审核');if(d.kind==='image'&&(authorizeImage({scope:{app,chat:d.group,type:'group',topic:d.topic},owner:true,senderType:'user',senderId:d.owner,sourceId:d.sourceId})!==true||typeof inspectImage!=='function'||typeof sendGroupImage!=='function'||inspectImage(d.imageFile).sha256!==d.imageSha256))throw Error('审核图片已变化，请重新审核');d.status='sending';store.save();
   try{if(d.kind==='schedule'){if(typeof commitSchedule!=='function')throw Error('任务服务未配置');const result=await commitSchedule({scope:{app,chat:d.group,type:'group',topic:d.topic},owner:true,senderType:'user',senderId:d.owner,sourceId:d.sourceId},d.schedule);if(result?.created!==true||!result.id)throw Error('任务创建状态未确认');d.status='sent';d.scheduleId=result.id;store.save();return {scheduled:true,id,nextAt:result.next_at};}const receipt=d.kind==='image'?await sendGroupImage(d.group,d.imageFile,d.id,{topic:d.topic,sourceId:d.sourceId,expectedSha256:d.imageSha256}):await sendGroup(d.group,d.content,d.id,{topic:d.topic,sourceId:d.sourceId});if(!receipt?.message_id||receipt.deliveryVerified!==true)throw Error('群消息回执未验证');d.status='sent';d.messageId=receipt.message_id;store.save();return {sent:true,id};}catch{d.status='uncertain';store.save();throw Error(d.kind==='schedule'?'定时任务创建状态未确认，请先核对，勿重复创建':'群消息发送状态未确认，请先核对，勿重复发送');}
  }
 };
}
