import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {validate} from '../src/config.mjs';
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Read-only migration candidate. It never starts a task or writes to a service.
export function prepareLegacyProactive({sourceConfig,sourceStates,sourceAuthorizedGroups,sourceScheduler,sourceProactive,targetConfig,targetStates}){
 if(!Array.isArray(sourceConfig?.apps)||!sourceStates||!sourceAuthorizedGroups||!sourceScheduler||!sourceProactive||!targetStates)throw Error('主动聊天迁移输入不完整');
 const config=structuredClone(targetConfig),scheduler={},proactive={},items=[],used=new Set(config.schedules.map(x=>x.id));
 for(const app of sourceConfig.apps||[]){
  if(!app.enabled)continue;
  if(!Array.isArray(sourceStates[app.id]?.groups)||!Array.isArray(sourceAuthorizedGroups[app.id]))throw Error('原应用群状态或授权清单不完整');
  for(const chatId of sourceStates[app.id].groups){
   const feature=sourceConfig.groupFeatures?.[app.id]?.[chatId]||{};if(feature.proactiveEnabled===false)continue;if(!Array.isArray(sourceAuthorizedGroups[app.id])||!sourceAuthorizedGroups[app.id].includes(chatId))throw Error('原群授权尚未核验');
   const target=targetStates[app.id],group=config.groupAccess?.find(g=>g.app===app.id&&g.chat===chatId);
   if(!target?.groups?.includes(chatId)||!group||!targetConfig.apps.some(x=>x.id===app.id))throw Error('主动聊天目标群身份未核验');
   const id='auto-proactive-'+crypto.createHash('sha256').update(app.id+':'+chatId).digest('hex').slice(0,20);
   if(used.has(id))throw Error('主动聊天任务与目标冲突');used.add(id);
   const weather=feature.proactiveWeather;
   if(weather!==undefined&&(!weather||typeof weather.city!=='string'||!Number.isFinite(weather.latitude)||!Number.isFinite(weather.longitude)))throw Error('原群天气配置无效');
   const job={id,name:'群主动聊天',enabled:false,app:app.id,chatId,type:'proactive',cron:'10 6-23 * * 1-5',timezone:'Asia/Singapore',prompt:'按当前群活动和已确认群公共记忆自然聊天。',...(weather?{weather:{...weather,windKmh:38.9,gustKmh:61.9}}:{})};
   const prior=sourceScheduler[id];if(prior!==undefined&&(!prior||typeof prior!=='object'||Array.isArray(prior)))throw Error('原主动聊天调度状态无效');
   const old=sourceProactive[id];if(old!==undefined&&(!old||typeof old!=='object'||Array.isArray(old)))throw Error('原主动聊天冷却状态无效');
   if(old&&(['lastTriggeredAt','sentAt','checkedAt'].some(key=>old[key]!==undefined&&(typeof old[key]!=='string'||!Number.isFinite(Date.parse(old[key]))))||(old.followups!==undefined&&!Array.isArray(old.followups))))throw Error('原主动聊天冷却状态无效');
   config.schedules.push(job);scheduler[id]={status:'migration_review',migrationOriginalEnabled:true,migrationOriginalStatus:prior?.status||'unknown',...(prior?.lastSlot?{migrationOriginalLastSlot:prior.lastSlot}:{})};
   if(old)proactive[id]=structuredClone(old);
   items.push({id,status:'staged_disabled',hasCooldownState:Boolean(old?.lastTriggeredAt||old?.sentAt),sourceStateDigest:old?digest(old):null});
  }
 }
 validate(config);
 return {format:'everbuddy-proactive-stage-v1',config,scheduler,proactive,items,sourceDigest:digest({sourceConfig,sourceStates,sourceAuthorizedGroups,sourceScheduler,sourceProactive}),targetDigest:digest({targetConfig,targetStates})};
}

export function mergeLegacyProactiveStage({stage,inputs,targetScheduler,targetProactive}){
 if(!targetScheduler||typeof targetScheduler!=='object'||Array.isArray(targetScheduler)||!targetProactive||typeof targetProactive!=='object'||Array.isArray(targetProactive))throw Error('目标主动聊天状态无效');
 const fresh=prepareLegacyProactive(inputs);if(JSON.stringify(stage)!==JSON.stringify(fresh))throw Error('主动聊天来源或草案已变化，请重新预览');
 for(const item of fresh.items)if(Object.hasOwn(targetScheduler,item.id)||Object.hasOwn(targetProactive,item.id))throw Error('目标主动聊天记录已存在，不能覆盖');
 return {config:fresh.config,scheduler:{...structuredClone(targetScheduler),...fresh.scheduler},proactive:{...structuredClone(targetProactive),...fresh.proactive},items:fresh.items};
}

function readJson(file){
 if(typeof file!=='string'||!path.isAbsolute(file))throw Error('输入文件须使用绝对路径');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const a=fs.fstatSync(fd);if(!a.isFile()||a.nlink!==1||a.size>50*1024*1024)throw Error('输入文件无效');const data=fs.readFileSync(fd),b=fs.fstatSync(fd);if(data.length!==a.size||a.size!==b.size||a.mtimeMs!==b.mtimeMs||a.ctimeMs!==b.ctimeMs)throw Error('输入文件正在变化');return JSON.parse(data)}finally{fs.closeSync(fd)}
}
export function loadLegacyProactiveInputs(spec){
 if(!spec||typeof spec!=='object'||!spec.sourceStatePaths||!spec.targetStatePaths)throw Error('主动聊天输入描述无效');
 const readStates=paths=>{if(!paths||typeof paths!=='object'||Array.isArray(paths))throw Error('应用状态路径无效');return Object.fromEntries(Object.entries(paths).map(([app,file])=>{if(!/^[A-Za-z0-9_-]+$/.test(app))throw Error('应用身份无效');return [app,readJson(file)];}));};
 return {sourceConfig:readJson(spec.sourceConfigPath),sourceStates:readStates(spec.sourceStatePaths),sourceAuthorizedGroups:spec.sourceAuthorizedGroups,sourceScheduler:readJson(spec.sourceSchedulerPath),sourceProactive:readJson(spec.sourceProactivePath),targetConfig:readJson(spec.targetConfigPath),targetStates:readStates(spec.targetStatePaths)};
}
export function verifyLegacyProactiveBundle(directory){
 const root=fs.realpathSync(directory),manifest=readJson(path.join(root,'manifest.json'));
 const config=readJson(path.join(root,'config.json')),scheduler=readJson(path.join(root,'scheduler.json')),proactive=readJson(path.join(root,'proactive.json')),items=readJson(path.join(root,'items.json'));
 if(manifest.format!=='everbuddy-proactive-bundle-v1'||!Array.isArray(items)||manifest.count!==items.length||manifest.configDigest!==digest(config)||manifest.schedulerDigest!==digest(scheduler)||manifest.proactiveDigest!==digest(proactive)||manifest.itemsDigest!==digest(items))throw Error('主动聊天迁移包校验失败');
 validate(config);for(const item of items){const jobs=config.schedules.filter(j=>j.id===item.id);if(item.status!=='staged_disabled'||jobs.length!==1||jobs[0].enabled!==false||scheduler[item.id]?.status!=='migration_review'||(item.sourceStateDigest&&digest(proactive[item.id])!==item.sourceStateDigest))throw Error('主动聊天状态未保持禁用或冷却记录不一致');}
 return {verified:true,staged:items.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [first,second,third,...extra]=process.argv.slice(2);if(extra.length)throw Error('参数过多');
 if(first==='verify'&&second&&!third){console.log(JSON.stringify(verifyLegacyProactiveBundle(path.resolve(second))));}
 else if(first==='bundle'&&second&&third){const spec=readJson(path.resolve(second)),inputs=loadLegacyProactiveInputs(spec),stage=readJson(spec.stagePath),bundle=mergeLegacyProactiveStage({stage,inputs,targetScheduler:readJson(spec.targetSchedulerPath),targetProactive:readJson(spec.targetProactivePath)});if(!path.isAbsolute(third))throw Error('输出目录须为绝对路径');fs.mkdirSync(third,{mode:0o700});for(const [name,value] of Object.entries({config:bundle.config,scheduler:bundle.scheduler,proactive:bundle.proactive,items:bundle.items}))fs.writeFileSync(path.join(third,name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});const manifest={format:'everbuddy-proactive-bundle-v1',count:bundle.items.length,configDigest:digest(bundle.config),schedulerDigest:digest(bundle.scheduler),proactiveDigest:digest(bundle.proactive),itemsDigest:digest(bundle.items)};fs.writeFileSync(path.join(third,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({staged:bundle.items.length,enabled:0}));}
 else if(first&&second&&!third){if(!path.isAbsolute(second))throw Error('输出文件须为绝对路径');const stage=prepareLegacyProactive(loadLegacyProactiveInputs(readJson(path.resolve(first))));fs.writeFileSync(second,JSON.stringify(stage,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({staged:stage.items.length,enabled:0,withCooldown:stage.items.filter(x=>x.hasCooldownState).length}));}
 else throw Error('用法：prepare-legacy-proactive.mjs <输入 JSON> <新草案 JSON> | bundle <输入 JSON> <新目录> | verify <目录>');
}
