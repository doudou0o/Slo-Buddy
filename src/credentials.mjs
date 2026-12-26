import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';
// The secret is returned only in process memory; it is never written into the config.
export function loadCredentials(app,{root,readKeychain=(service,account)=>execFileSync('/usr/bin/security',['find-generic-password','-w','-s',service,'-a',account],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}).trim()}={}){
 if(app.credentialSource==='keychain'){
  let secret;try{secret=readKeychain(app.keychain.service,app.keychain.account);}catch{throw Error('系统凭证不可用或无权读取');}
  if(typeof secret!=='string'||!secret||/[\r\n\0]/.test(secret))throw Error('系统凭证不可用或无权读取');
  return {FEISHU_APP_ID:app.appId,FEISHU_APP_SECRET:secret};
 }
 const text=fs.readFileSync(path.join(root,app.credentials),'utf8');const values={};for(const line of text.split('\n')){const m=line.match(/^([A-Z_]+)=(.*)$/);if(m)values[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}if(!values.FEISHU_APP_ID||!values.FEISHU_APP_SECRET)throw Error('应用缺少凭证');return values;
}
