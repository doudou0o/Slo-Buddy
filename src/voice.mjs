import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {voiceConfig,validateVoice,voiceScope,readVoiceKey} from './voice-config.mjs';import {voiceDecision,voicePreference,billableCharacters} from './voice-rules.mjs';
const exec=promisify(execFile);
const beijingDay=now=>new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
function binary(name){return ['/opt/homebrew/bin/','/usr/local/bin/','/usr/bin/'].map(p=>p+name).find(p=>fs.existsSync(p))||name;}
export async function convertVoice(buffer,{root,signal}){
 const parent=path.join(root,'.private/voice-tmp');fs.mkdirSync(parent,{recursive:true,mode:0o700});const dir=fs.mkdtempSync(path.join(parent,'clip-')),input=path.join(dir,'speech.mp3'),output=path.join(dir,'speech.ogg');
 try{fs.writeFileSync(input,buffer,{mode:0o600});await exec(binary('ffmpeg'),['-hide_banner','-loglevel','error','-y','-i',input,'-ac','1','-ar','48000','-c:a','libopus','-b:a','32k',output],{signal,timeout:30000});const r=await exec(binary('ffprobe'),['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',output],{signal,timeout:10000});const duration=Math.round(Number(r.stdout)*1000);if(!Number.isFinite(duration)||duration<=0||duration>600000)throw Error('语音时长无效');return {audio:fs.readFileSync(output),duration};}finally{fs.rmSync(dir,{recursive:true,force:true});}
}
export async function synthesizeMiniMax({key,text,config,signal,fetchImpl=fetch}){
 const response=await fetchImpl('https://api.minimax.cn/v1/t2a_v2',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:config.model,text,stream:false,voice_setting:{voice_id:config.voiceId,speed:config.speed,vol:1,pitch:0},audio_setting:{sample_rate:32000,bitrate:128000,format:'mp3',channel:1}}),signal:AbortSignal.any([signal,AbortSignal.timeout(120000)].filter(Boolean))});
 // Bound response memory: non-streaming hex audio is at most 16MB here.
 const chunks=[];let size=0;if(response.body?.[Symbol.asyncIterator]){for await(const part of response.body){size+=part.length;if(size>16*1024*1024){await response.body.cancel?.().catch(()=>{});throw Error('语音响应超过大小上限');}chunks.push(part);}}
 const result=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):await response.json();
 if(!response.ok||result.base_resp?.status_code!==0)throw Error('MiniMax 语音失败：HTTP '+response.status+'，code='+result.base_resp?.status_code);
 if(typeof result.data?.audio!=='string'||!result.data.audio.length||result.data.audio.length%2||!/^[a-f0-9]+$/i.test(result.data.audio))throw Error('MiniMax 未返回有效音频');
 return {audio:Buffer.from(result.data.audio,'hex'),usage:Number(result.extra_info?.usage_characters)||billableCharacters(text),duration:result.extra_info?.audio_length};
}
export class VoiceOutput{
 constructor({root,getConfig,sendAudio,authorized=()=>true,synthesize=synthesizeMiniMax,convert=convertVoice,clock=()=>new Date(),log=()=>{}}){Object.assign(this,{root,getConfig,sendAudio,authorized,synthesize,convert,clock,log});this.file=path.join(root,'.private/voice-state.json');this.active=0;this.closed=false;this.previewControllers=new Set();this.data={entries:[],preferences:{}};
  try{this.data=JSON.parse(fs.readFileSync(this.file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}for(const e of this.data.entries)if(['generating','converting','sending'].includes(e.status))e.status=e.status==='sending'?'unknown':'interrupted';this.save();
 }
 config(){return voiceConfig(this.getConfig());}
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const cutoff=this.clock().getTime()-30*86400000;this.data.entries=this.data.entries.filter(e=>Date.parse(e.at)>=cutoff);fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.data),{mode:0o600});fs.renameSync(this.file+'.tmp',this.file);}
 preferenceKey(target,sender){return voiceScope(target)+':'+sender;}
 observePreference(target,sender,input){const mode=voicePreference(input);if(!mode)return;const key=this.preferenceKey(target,sender);if(mode==='text')this.data.preferences[key]='text';else delete this.data.preferences[key];this.save();}
 status(){const c=this.config(),day=beijingDay(this.clock());const entries=this.data.entries.filter(e=>e.day===day);return {config:c,keyConfigured:Boolean(readVoiceKey(this.root)),todayCharacters:entries.reduce((n,e)=>n+e.characters,0),dailyLimit:c.dailyCharacters,active:this.active,recent:this.data.entries.slice(-10).reverse().map(({id,at,status,characters,reason,model,messageId})=>({id,at,status,characters,reason,model,messageId}))};}
 async speak({target,input,output,senderType='user',senderId='',sourceId,signal,task=false,valid=()=>true,origin='reply'}){
  const c=this.config();this.observePreference(target,senderId,input);
  const d=voiceDecision({config:c,target,input,output,senderType,task,muted:this.data.preferences[this.preferenceKey(target,senderId)]==='text',origin});
  if(!d.send)return {sent:false,reason:d.reason};
  if(!this.authorized(target)||!valid()||this.closed||signal?.aborted)return {sent:false,reason:'会话已停止或失去授权'};
  const id=crypto.createHash('sha256').update(voiceScope(target)+':'+sourceId).digest('hex');
  try{return await this.run({id,text:d.text,c,target,signal,valid:()=>!this.closed&&valid()&&this.authorized(target)&&JSON.stringify(this.config())===JSON.stringify(c),reason:d.reason});}catch(e){this.log('voice_failed',{app:target.app,chatId:target.chat,error:this.safeError(e)});return {sent:false,reason:this.safeError(e)};}
 }
 safeError(e){let text=String(e?.message||'语音处理失败');const key=readVoiceKey(this.root);if(key)text=text.split(key).join('[已隐藏]');return text.replace(/sk-[A-Za-z0-9_-]+/g,'[已隐藏]').slice(0,240);}
 async preview(text,config){const c={...this.config(),...config};c.dailyCharacters=Math.min(c.dailyCharacters,this.config().dailyCharacters);validateVoice(c,this.getConfig().apps);if(typeof text!=='string'||!text.trim()||text.length>150)throw Error('试听文本须为1至150字');const controller=new AbortController();this.previewControllers.add(controller);try{return await this.run({id:'preview-'+crypto.randomUUID(),text,c,signal:controller.signal,valid:()=>!this.closed,reason:'页面试听',preview:true});}finally{this.previewControllers.delete(controller);}}
 async run({id,text,c,target,signal,valid,reason,preview=false}){
  if(this.data.entries.some(e=>e.id===id))return {sent:false,reason:'本次回复语音已处理，不重复发送'};
  const key=readVoiceKey(this.root);if(!key)throw Error('MiniMax API Key 尚未配置');if(this.active>=2)throw Error('语音生成繁忙，本次保留文字');
  const characters=billableCharacters(text),day=beijingDay(this.clock()),used=this.data.entries.filter(e=>e.day===day).reduce((n,e)=>n+e.characters,0);if(used+characters>c.dailyCharacters)throw Error('今日语音合成已达到字符上限');
  const entry={id,at:this.clock().toISOString(),day,characters,status:'generating',reason,model:c.model,...(target?{scope:voiceScope(target)}:{})};this.data.entries.push(entry);this.save();this.active++;
  const start=Date.now();try{
   signal?.throwIfAborted();if(!valid())throw Error('语音已取消');const generated=await this.synthesize({key,text,config:c,signal});entry.characters=Number.isFinite(generated.usage)&&generated.usage>0?Math.ceil(generated.usage):characters;entry.usageReported=Number.isFinite(generated.usage)&&generated.usage>0;entry.generationMs=Date.now()-start;this.save();
   signal?.throwIfAborted();if(!valid())throw Error('生成期间会话或配置变化，取消语音');
   if(preview){entry.status='preview';this.save();return {audio:generated.audio.toString('base64'),mime:'audio/mpeg',characters:entry.characters,duration:generated.duration};}
   entry.status='converting';this.save();const converted=await this.convert(generated.audio,{root:this.root,signal});signal?.throwIfAborted();if(!valid())throw Error('语音发送前会话或配置变化，已取消');
   // The persisted sending reservation prevents duplicate delivery after errors/restarts.
   entry.status='sending';this.save();const receipt=await this.sendAudio(target,converted,{uuid:id.slice(0,32),signal});if(!receipt?.message_id)throw Error('飞书语音缺少发送回执');entry.messageId=receipt.message_id;entry.status=receipt.deliveryVerified===true?'sent':'unverified';entry.duration=converted.duration;entry.elapsedMs=Date.now()-start;this.save();this.log('voice_sent',{app:target.app,chatId:target.chat,messageId:receipt.message_id,characters:entry.characters,verified:receipt.deliveryVerified===true});return {sent:true,message_id:receipt.message_id,verified:receipt.deliveryVerified===true};
  }catch(e){entry.status=entry.status==='sending'?'unknown':signal?.aborted||!valid()?'cancelled':'failed';entry.reason=this.safeError(e);this.save();throw Error(entry.reason);}finally{this.active--;}
 }
 stop(){this.closed=true;for(const c of this.previewControllers)c.abort(new Error('服务停止'));}
}
