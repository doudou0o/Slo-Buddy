import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';

// One durable in-flight creation per app/chat/topic; never retry an uncertain create.
export function documentCreateIntent(root,app,chat){
 const dir=path.join(root,'.private',app,'document-create-intents');
 const file=path.join(dir,crypto.createHash('sha256').update(chat).digest('hex')+'.json');
 const read=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw Error('新建文档记录无法读取，请管理员核对，不要重试创建')}};
 return {
  begin(title,folder){fs.mkdirSync(dir,{recursive:true,mode:0o700});let fd;try{fd=fs.openSync(file,'wx',0o600)}catch(e){if(e.code==='EEXIST')throw Error('已有新建文档待核对，禁止重复创建');throw e}try{fs.writeFileSync(fd,JSON.stringify({title,folder,startedAt:new Date().toISOString()}));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}},
  record(document){const value=read();if(!value)throw Error('新建文档记录缺失');value.document_id=document.document_id;value.url=document.url;const fd=fs.openSync(file,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}},
  pending:read,
  clear(id){const value=read();if(!value||!id||value.document_id!==id)throw Error('新建文档记录不匹配');fs.unlinkSync(file)},
  clearConfirmedAbsent(){const value=read();if(!value||value.document_id)throw Error('此记录含文档 ID 或不存在，不能按未创建处理');fs.unlinkSync(file)}
 };
}
