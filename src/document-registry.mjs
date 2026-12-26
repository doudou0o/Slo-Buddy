import fs from 'node:fs';import path from 'node:path';import {root} from './config.mjs';
export function documentRegistry(app,chat){
 const file=path.join(root,'.private',app,'documents.json');
 const load=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
 const save=data=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2),{mode:0o600});fs.renameSync(file+'.tmp',file);};
 const update=fn=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const lock=file+'.lock';let fd;try{fd=fs.openSync(lock,'wx',0o600)}catch(e){if(e.code==='EEXIST')throw Error('文档登记正在写入或锁需人工核查，请勿重试创建');throw e}try{fs.writeFileSync(fd,String(process.pid));const data=load();fn(data);save(data)}finally{fs.closeSync(fd);fs.unlinkSync(lock)}};
 return {
  ids:()=>Object.keys(load()[chat]||{}),
  isPrivacyPending:id=>Object.values(load()).some(entries=>entries?.[id]?.privacyStatus==='pending'),
  ownPending:id=>load()[chat]?.[id]?.privacyStatus==='pending',
  add(document){update(data=>{data[chat]??={};data[chat][document.document_id]={title:document.title||'',url:document.url,createdAt:new Date().toISOString(),...(document.privacyStatus?{privacyStatus:document.privacyStatus}:{})};});},
  markClosed(id){update(data=>{if(data[chat]?.[id]?.privacyStatus!=='pending')throw Error('文档不属于当前会话的待核验文档');data[chat][id].privacyStatus='closed';});}
 };
}
