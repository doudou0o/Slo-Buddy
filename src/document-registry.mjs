import fs from 'node:fs';import path from 'node:path';import {root} from './config.mjs';
export function documentRegistry(app,chat){
 const file=path.join(root,'.private',app,'documents.json');
 const load=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
 const save=data=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2),{mode:0o600});fs.renameSync(file+'.tmp',file);};
 return {
  ids:()=>Object.keys(load()[chat]||{}),
  isPrivacyPending:id=>Object.values(load()).some(entries=>entries?.[id]?.privacyStatus==='pending'),
  ownPending:id=>load()[chat]?.[id]?.privacyStatus==='pending',
  add(document){const data=load();data[chat]??={};data[chat][document.document_id]={title:document.title||'',url:document.url,createdAt:new Date().toISOString(),...(document.privacyStatus?{privacyStatus:document.privacyStatus}:{})};save(data);},
  markClosed(id){const data=load();if(data[chat]?.[id]?.privacyStatus!=='pending')throw Error('文档不属于当前会话的待核验文档');data[chat][id].privacyStatus='closed';save(data);}
 };
}
