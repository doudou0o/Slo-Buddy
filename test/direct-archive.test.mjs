import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {archiveDirectMessage} from '../src/direct-archive.mjs';
import {Bot,Store} from '../src/core.mjs';

test('owner private archive preserves legacy format, media and local timezone', t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'everbuddy-archive-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const at=Date.parse('2026-12-01T17:00:00Z');
 archiveDirectMessage({messageId:'m1',text:'hello',timestamp:at},{directory,timeZone:'America/Los_Angeles'});
 archiveDirectMessage({messageId:'m2',messageType:'image',rawContent:'{"image_key":"ref"}',timestamp:at},{directory,timeZone:'America/Los_Angeles'});
 const rows=fs.readFileSync(path.join(directory,'2026-12-02.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows[0].source,'agent-july-feishu-direct');assert.equal(rows[0].local_date,'2026-12-01');assert.equal(rows[1].raw_content,'{"image_key":"ref"}');assert.equal(fs.statSync(path.join(directory,'2026-12-02.jsonl')).mode&0o777,0o600);
});

test('only authorized owner private requests reach archive, without retry duplicates',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'everbuddy-archive-bot-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new Store(dir);store.data.users=['owner'];const seen=[];
 const bot=new Bot({store,agent:{run:async()=> 'ok'},send:async()=>{},onOwnerMessage:x=>seen.push(x)});bot.botOpenId='bot';
 const make=(id,who='owner',type='p2p')=>({sender:{sender_type:'user',sender_id:{open_id:who}},message:{message_id:id,chat_id:'chat',chat_type:type,message_type:'text',content:JSON.stringify({text:'hello'}),...(type==='group'?{mentions:[{key:'@bot',id:{open_id:'bot'}}]}:{})}});
 bot.accept(make('private'));bot.accept(make('stranger','stranger'));bot.accept(make('group','owner','group'));await Promise.all([...bot.pending]);
 await bot.handle({...make('retry'),quotaRetry:true});assert.deepEqual(seen.map(x=>x.messageId),['private']);
});

test('rich post retains visible text and attachment references',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'everbuddy-post-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const raw=JSON.stringify({zh_cn:{title:'标题',content:[[{tag:'text',text:'正文'},{tag:'img',image_key:'ref'}]]}});
 archiveDirectMessage({messageId:'post',messageType:'post',rawContent:raw,timestamp:Date.parse('2026-12-01T17:00:00Z')},{directory,timeZone:'Asia/Singapore'});
 const row=JSON.parse(fs.readFileSync(path.join(directory,'2026-12-02.jsonl'),'utf8'));assert.equal(row.text,'标题\n正文');assert.equal(row.raw_content,raw);
});
