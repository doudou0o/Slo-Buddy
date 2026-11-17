import fs from 'node:fs';
import path from 'node:path';
export const voiceDefaults={enabled:false,provider:'minimax',model:'speech-2.8-hd',voiceId:'Chinese_casual_guide_nv1',speed:0.9,dailyCharacters:2000,targets:[]};
export function voiceConfig(config){return {...voiceDefaults,...config.voice};}
export function voiceScope(t){return JSON.stringify([t.app,t.chat,t.type,t.topic||'']);}
export function validateVoice(input,apps=[]){
 if(input===undefined)return;
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('语音配置无效');
 const allowed=new Set(Object.keys(voiceDefaults));if(Object.keys(input).some(k=>!allowed.has(k)))throw Error('语音配置包含不支持的字段；密钥须单独保存');
 const c=voiceConfig({voice:input});
 if(typeof c.enabled!=='boolean'||c.provider!=='minimax'||!['speech-2.8-hd','speech-2.8-turbo'].includes(c.model))throw Error('语音开关、服务或模型无效');
 if(typeof c.voiceId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(c.voiceId))throw Error('请填写有效音色 ID');
 if(!Number.isFinite(c.speed)||c.speed<0.5||c.speed>2)throw Error('语速范围为 0.5 至 2');
 if(!Number.isInteger(c.dailyCharacters)||c.dailyCharacters<1||c.dailyCharacters>100000)throw Error('每日合成上限须为 1 至 100000 个计费字符');
 if(!Array.isArray(c.targets)||c.targets.length>100)throw Error('语音会话范围无效');const seen=new Set();
 for(const t of c.targets){if(!t||!apps.some(a=>a.id===t.app)||typeof t.chat!=='string'||!t.chat||!['group','p2p'].includes(t.type)||!['off','requested','chat'].includes(t.mode)||t.topic)throw Error('语音会话配置无效');const key=voiceScope(t);if(seen.has(key))throw Error('语音会话重复');seen.add(key);}
}
export function readVoiceKey(root){const file=path.join(root,'.private/providers/minimax.env');try{return fs.readFileSync(file,'utf8').match(/^MINIMAX_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g,'')||'';}catch(e){if(e.code==='ENOENT')return '';throw e;}}
export function saveVoiceKey(root,key){
 if(typeof key!=='string'||key.length<10||key.length>4096||/[\r\n\s]/.test(key))throw Error('API Key 格式无效');
 const dir=path.join(root,'.private/providers');fs.mkdirSync(dir,{recursive:true,mode:0o700});const file=path.join(dir,'minimax.env');let value='';try{value=fs.readFileSync(file,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
 const line='MINIMAX_API_KEY='+key;value=/^MINIMAX_API_KEY=.*$/m.test(value)?value.replace(/^MINIMAX_API_KEY=.*$/m,()=>line):value.trimEnd()+'\n'+line+'\n';fs.writeFileSync(file+'.tmp',value,{mode:0o600});fs.renameSync(file+'.tmp',file);fs.chmodSync(file,0o600);
}
