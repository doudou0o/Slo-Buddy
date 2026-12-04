import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { documentId, outputFile, Feishu } from '../src/feishu.mjs';
test('document URLs cannot redirect credentials to another host', () => {
  assert.equal(documentId('https://team.feishu.cn/docx/abc123'), 'abc123');
  assert.throws(() => documentId('https://evil.com/docx/abc123'));
  assert.throws(() => documentId('https://feishu.cn.evil.com/docx/abc123'));
  assert.throws(() => documentId('https://team.feishu.cn/wiki/abc123'));
});
test('uploads reject credentials, traversal, and symlinks outside artifacts', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'fsbot-files-')); t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dir,'artifacts')); fs.writeFileSync(path.join(dir,'.env'),'secret');
  fs.writeFileSync(path.join(dir,'artifacts','good.txt'),'ok');
  fs.symlinkSync(path.join(dir,'.env'),path.join(dir,'artifacts','link.txt'));
  assert.equal(outputFile(dir,'artifacts/good.txt'),fs.realpathSync(path.join(dir,'artifacts','good.txt')));
  assert.throws(()=>outputFile(dir,'.env')); assert.throws(()=>outputFile(dir,'artifacts/../.env'));
  assert.throws(()=>outputFile(dir,'artifacts/link.txt'));
});
test('API errors do not include credentials or request bodies', async () => {
  const api=new Feishu({appId:'id',appSecret:'secret',root:'/tmp',fetchImpl:async()=>new Response(JSON.stringify({code:999,msg:'secret'}),{status:403})});
  await assert.rejects(()=>api.token(),e=>!e.message.includes('secret'));
});
test('reviewed image rejects changed bytes before any upload',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'review-upload-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));fs.mkdirSync(path.join(dir,'artifacts'));fs.writeFileSync(path.join(dir,'artifacts','image.png'),'changed');let requests=0;const api=new Feishu({root:dir,appId:'id',appSecret:'secret',fetchImpl:async()=>{requests++;throw Error('must not call')}});await assert.rejects(()=>api.sendFile('chat','artifacts/image.png',true,{expectedSha256:'a'.repeat(64)}),/图片已变化/);assert.equal(requests,0);
});
test('reviewed image uploads exactly the verified bytes',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'review-upload-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));fs.mkdirSync(path.join(dir,'artifacts'));const bytes=Buffer.from('synthetic-image');fs.writeFileSync(path.join(dir,'artifacts','image.png'),bytes);const crypto=await import('node:crypto'),digest=crypto.createHash('sha256').update(bytes).digest('hex'),calls=[];const api=new Feishu({root:dir,appId:'id',appSecret:'secret'});api.request=async(route,options)=>{calls.push({route,options});return calls.length===1?{image_key:'image'}:{message_id:'message'}};const result=await api.sendFile('chat','artifacts/image.png',true,{expectedSha256:digest});assert.equal(result.message_id,'message');assert.equal(result.image_key,'image');assert.deepEqual(Buffer.from(await calls[0].options.body.get('image').arrayBuffer()),bytes);assert.equal(calls.length,2);
});

test('rich text preserves instructions and downloads embedded images', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fsbot-post-'));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const api = new Feishu({root}); const routes=[];
  api.request = async route => {routes.push(route);return Buffer.from('test image');};
  const result=await api.downloadMessage({message_type:'post',message_id:'message',chat_id:'chat',content:JSON.stringify({title:'标题',content:[[{tag:'at',user_id:'bot'},{tag:'text',text:'描述图片'}],[{tag:'img',image_key:'image'},{tag:'img',image_key:'image'}]]})});
  assert.equal(result.text,'标题\n描述图片'); assert.equal(result.images.length,1);
  assert.equal(routes.length,1);assert.match(routes[0],/resources\/image\?type=image$/);
});
test('incoming attachments from different applications use separate scopes even for the same chat',async t=>{const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');const temp=fs.mkdtempSync(path.join(os.tmpdir(),'buddy-media-scope-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));const a=new Feishu({root:temp,appId:'a',appSecret:'fake',scopeApp:'a'}),b=new Feishu({root:temp,appId:'b',appSecret:'fake',scopeApp:'b'});a.request=b.request=async()=>Buffer.from('fixture');const message={message_type:'image',message_id:'m',chat_id:'same',content:JSON.stringify({image_key:'key'})};const x=await a.downloadMessage(message),y=await b.downloadMessage(message);assert.notEqual(path.dirname(x.images[0]),path.dirname(y.images[0]));});
test('group image cache survives transient resource errors but stays within app and chat',async t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'feishu-cache-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const a=new Feishu({root,appId:'a',appSecret:'fake',scopeApp:'a'}),b=new Feishu({root,appId:'b',appSecret:'fake',scopeApp:'b'});let fail=false;a.request=async()=>{if(fail)throw Error('expired');return Buffer.from('image-fixture')};b.request=async()=>{throw Error('expired')};const message={message_type:'image',message_id:'m',chat_type:'group',chat_id:'group',content:JSON.stringify({image_key:'img'})};await a.downloadMessage(message);fail=true;const result=await a.downloadMessage(message);assert.equal(fs.readFileSync(result.images[0],'utf8'),'image-fixture');await assert.rejects(b.downloadMessage(message),/expired/);await assert.rejects(a.downloadMessage({...message,chat_id:'other'}),/expired/);await assert.rejects(a.downloadMessage({...message,chat_type:'p2p'}),/expired/);await assert.rejects(a.downloadMessage({...message,content:JSON.stringify({image_key:'different'})}),/expired/);const cache=fs.readdirSync(path.dirname(result.images[0])).find(x=>x.startsWith('group-image-cache-'));fs.utimesSync(path.join(path.dirname(result.images[0]),cache),new Date(0),new Date(0));await assert.rejects(a.downloadMessage(message),/expired/);});
