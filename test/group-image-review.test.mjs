import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createGroupReviewQueue} from '../src/group-review.mjs';
import {inspectReviewImage} from '../src/review-image-file.mjs';

function fixture(t){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'everbuddy-image-review-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const file=path.join(root,'image.png');fs.writeFileSync(file,'synthetic-image');const sent=[],state={allowed:true,imageAllowed:true},store={data:{},save(){}};
 const queue=createGroupReviewQueue({store,app:'main',privateChatFor:()=> 'private',authorizeGroup:()=>state.allowed,authorizeImage:()=>state.imageAllowed,inspectImage:p=>inspectReviewImage(root,p),groupLabelFor:()=> 'group label',sendPrivate:async(chat,text)=>{sent.push({type:'text',chat,text});return {message_id:'notice',deliveryVerified:true}},sendPrivateImage:async(chat)=>{sent.push({type:'image',chat});return {message_id:'preview',deliveryVerified:true}},sendGroupImage:async(chat)=>{sent.push({type:'image',chat});return {message_id:'delivered',deliveryVerified:true}},sendGroup:async()=>{throw Error('unexpected text')}});
 const group={scope:{app:'main',type:'group',chat:'group',topic:'topic'},owner:true,senderType:'user',senderId:'owner',sourceId:'source'},privateCtx={scope:{app:'main',type:'private',chat:'private'},owner:true,senderType:'user',senderId:'owner'};return {root,file,queue,store,sent,state,group,privateCtx};
}
test('image preview stays private and same owner approval delivers once',async t=>{const f=fixture(t),r=await f.queue.prepareImage(f.group,{file:f.file});assert.deepEqual(f.sent.map(x=>x.chat),['private','private']);await f.queue.approve({...f.privateCtx,originalText:'确认发送 '+r.id},r.id);assert.equal(f.sent[2].chat,'group');await assert.rejects(f.queue.approve({...f.privateCtx,originalText:'确认发送 '+r.id},r.id));});
test('changed image and revoked image permission prevent group delivery',async t=>{const f=fixture(t),r=await f.queue.prepareImage(f.group,{file:f.file});f.state.imageAllowed=false;await assert.rejects(f.queue.approve({...f.privateCtx,originalText:'确认发送 '+r.id},r.id),/图片已变化/);f.state.imageAllowed=true;fs.writeFileSync(f.file,'different');await assert.rejects(f.queue.approve({...f.privateCtx,originalText:'确认发送 '+r.id},r.id),/图片已变化/);assert.equal(f.sent.length,2);});
test('image inspection rejects links and files outside the configured root',t=>{const f=fixture(t),link=path.join(f.root,'link.png');fs.symlinkSync(f.file,link);assert.throws(()=>inspectReviewImage(f.root,link));assert.throws(()=>inspectReviewImage(f.root,'/etc/hosts'));});
test('unverified image preview stays uncertain and cannot be approved',async t=>{const f=fixture(t),q=createGroupReviewQueue({store:f.store,app:'main',privateChatFor:()=> 'private',authorizeGroup:()=>true,authorizeImage:()=>true,inspectImage:p=>inspectReviewImage(f.root,p),sendPrivate:async()=>({message_id:'n',deliveryVerified:true}),sendPrivateImage:async()=>({message_id:'maybe',deliveryVerified:false}),sendGroupImage:async()=>{throw Error('must not send')}});await assert.rejects(q.prepareImage(f.group,{file:f.file}),/状态未确认/);assert.equal(Object.values(f.store.data.groupReviews)[0].status,'uncertain');});
