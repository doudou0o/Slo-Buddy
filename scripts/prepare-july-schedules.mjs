import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {pathToFileURL} from 'node:url';import {validate} from '../src/config.mjs';import {mentionTargets} from '../src/mentions.mjs';
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function prepareJulySchedules({sourceConfig,sourceState,targetConfig,targetStates,reminderMappings={}}){
 if(!Array.isArray(sourceConfig?.schedules)||!sourceState||typeof sourceState!=='object'||!targetStates||typeof targetStates!=='object')throw Error('迁移输入无效');
 const config=structuredClone(targetConfig),state={},items=[],used=new Set(config.schedules.map(j=>j.id));
 for(const old of sourceConfig.schedules){
  if(!old||typeof old.id!=='string'||used.has(old.id))throw Error('旧任务 ID 无效或与目标冲突');used.add(old.id);
  const reminder=old.type==='weekly-doudou'?reminderMappings[old.id]:undefined;
  if(!['message','group-daily'].includes(old.type)&&!reminder){items.push({id:old.id,type:old.type||'unknown',status:'unsupported',sourceDigest:digest(old)});continue;}
  if(reminder&&(old.type!=='weekly-doudou'||old.origin!=='group-reminder'||reminder.expectedSourceDigest!==digest(old)||reminder.app!==old.app||reminder.chatId!==old.chatId))throw Error('群提醒映射与旧任务不一致');
  if(old.type==='group-daily'&&(old.origin!=='openclaw-migrated'||!targetConfig.groupAccess?.some(g=>g.app===old.app&&g.chat===old.chatId)))throw Error('旧群日报来源或目标群配置未核验');
  const target=targetStates[old.app];const chat=target?.chats?.[old.chatId];if(!target||!((chat?.type==='p2p')||(chat?.type==='group'&&target.groups?.includes(old.chatId))||(!chat&&target.groups?.includes(old.chatId))))throw Error('目标应用或会话身份未迁移');
  if(reminder){const targets=mentionTargets(target,old.chatId);if(!target.groups?.includes(old.chatId)||!targetConfig.groupAccess?.some(g=>g.app===old.app&&g.chat===old.chatId)||typeof reminder.prompt!=='string'||!reminder.prompt.trim()||reminder.prompt.length>4000||/<\/?at\b|@_user_/i.test(reminder.prompt)||!Array.isArray(reminder.mentions)||reminder.mentions.length<1||reminder.mentions.length>10||new Set(reminder.mentions).size!==reminder.mentions.length||reminder.mentions.some(id=>!/^ou_[A-Za-z0-9]+$/.test(id)||!targets.some(t=>t.id===id&&t.type==='user')))throw Error('群提醒内容或提及成员未核验');}
  if(old.type==='group-daily'&&!target.groups?.includes(old.chatId))throw Error('目标群身份未迁移');
  if(old.type==='group-daily')config.groupAccess.find(g=>g.app===old.app&&g.chat===old.chatId).dailyContextEnabled=true;
  if(typeof old.prompt!=='string'||!old.prompt||typeof old.timezone!=='string'||typeof old.enabled!=='boolean')throw Error('旧消息任务结构无效');
  if(Boolean(old.at)===Boolean(old.cron))throw Error('旧任务时间格式无效');
  const job={id:old.id,app:old.app,chatId:old.chatId,name:old.name||'',type:reminder?'message':old.type,prompt:reminder?reminder.prompt:old.prompt,timezone:old.timezone,cron:old.cron||'0 0 * * *',enabled:false,...(old.at?{runAt:old.at}:{}),...(old.topicId?{topicId:old.topicId}:{}),...(reminder?{mentions:reminder.mentions}:old.mentions?{mentions:old.mentions}:{})};
  const prior=sourceState[old.id];if(prior!==undefined&&(!prior||typeof prior!=='object'||Array.isArray(prior)))throw Error('旧任务状态无效');
  let onceClaimed=false;if(old.at){if(!Number.isFinite(Date.parse(old.at)))throw Error('旧任务时间无效');const knownUnclaimed=prior&&!prior.lastSlot&&['pending','scheduled',undefined].includes(prior.status)&&prior.nextAt===old.at;onceClaimed=!knownUnclaimed;}
  config.schedules.push(job);state[job.id]={status:'migration_review',...(job.runAt?{onceClaimed}:{}),migrationOriginalStatus:prior?.status||'unknown',migrationOriginalEnabled:old.enabled,...(prior?.lastSlot?{migrationOriginalLastSlot:prior.lastSlot}:{})};
  items.push({id:old.id,type:old.type,status:'staged_disabled',originalEnabled:old.enabled,onceClaimed});
 }
 validate(config);return {format:'everbuddy-schedule-stage-v1',config,state,items,sourceConfigDigest:digest(sourceConfig),sourceStateDigest:digest(sourceState),targetConfigDigest:digest(targetConfig)};
}
function readJson(file){const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>50*1024*1024)throw Error('输入文件无效');const data=fs.readFileSync(fd);const end=fs.fstatSync(fd);if(data.length!==st.size||end.size!==st.size||end.mtimeMs!==st.mtimeMs||end.ctimeMs!==st.ctimeMs)throw Error('输入文件读取期间发生变化');return JSON.parse(data)}finally{fs.closeSync(fd)}}
export function loadScheduleInputs(spec){
 if(!spec||typeof spec!=='object'||Array.isArray(spec))throw Error('输入描述无效');
 if(spec.sourceConfig&&spec.sourceState&&spec.targetConfig&&spec.targetStates)return spec;
 const paths=[spec.sourceConfigPath,spec.sourceStatePath,spec.targetConfigPath];if(paths.some(p=>typeof p!=='string'||!path.isAbsolute(p))||!spec.targetStatePaths||typeof spec.targetStatePaths!=='object'||Array.isArray(spec.targetStatePaths))throw Error('请输入各状态文件的绝对路径');
 const targetStates={};for(const [app,file] of Object.entries(spec.targetStatePaths)){if(!/^[a-zA-Z0-9_-]{1,80}$/.test(app)||typeof file!=='string'||!path.isAbsolute(file))throw Error('目标应用状态路径无效');targetStates[app]=readJson(file);}
 return {sourceConfig:readJson(spec.sourceConfigPath),sourceState:readJson(spec.sourceStatePath),targetConfig:readJson(spec.targetConfigPath),targetStates,reminderMappings:spec.reminderMappings||{}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const [input,output,...extra]=process.argv.slice(2);if(!input||!output||extra.length)throw Error('用法：node scripts/prepare-july-schedules.mjs <本地输入 JSON> <新 staging JSON>');const result=prepareJulySchedules(loadScheduleInputs(readJson(input)));fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({staged:result.items.filter(x=>x.status==='staged_disabled').length,unsupported:result.items.filter(x=>x.status==='unsupported').length,enabled:0}));}
