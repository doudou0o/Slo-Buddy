import crypto from 'node:crypto';

function current(config,app,chat){const entry=config.groupAccess?.find(g=>g.app===app&&g.chat===chat);const background=entry?.background||'',preferences=entry?.preferences||'',defaultFolder=entry?.defaultFolder||'';return {background,preferences,defaultFolder,version:crypto.createHash('sha256').update(JSON.stringify([background,preferences,defaultFolder])).digest('hex')};}
export function groupProfileAction({context,action,args={},load,save}){
 const {scope}=context;if(scope?.type!=='group'||!scope.app||!scope.chat)throw Error('仅能管理当前群配置');
 const config=load(),before=current(config,scope.app,scope.chat);if(action==='get')return before;
 if(action!=='update')throw Error('未知群配置操作');
 const keys=Object.keys(args);if(keys.some(k=>!['version','background','preferences','appendBackground','appendPreferences'].includes(k))||typeof args.version!=='string'||!(/^[a-f0-9]{64}$/).test(args.version)||!['background','preferences','appendBackground','appendPreferences'].some(k=>Object.hasOwn(args,k)))throw Error('群配置更新参数无效');
 for(const key of ['background','preferences'])if(Object.hasOwn(args,key)&&(typeof args[key]!=='string'||args[key].length>20000))throw Error('群背景或偏好无效');
 for(const [add,field] of [['appendBackground','background'],['appendPreferences','preferences']])if(Object.hasOwn(args,add)&&(typeof args[add]!=='string'||!args[add].trim()||args[add].length>4000||Object.hasOwn(args,field)))throw Error('群配置追加参数无效');
 if(before.version!==args.version)throw Error('群配置已变化，请重新读取后再更新');
 const existing=config.groupAccess?.find(g=>g.app===scope.app&&g.chat===scope.chat);if(!existing&&(config.groupAccessDefault||'all')!=='owner')throw Error('请先为此群明确配置成员与机器人权限');const append=(original,value)=>{const addition=value.trim();return original.split('\n').some(line=>line.trim()===addition)?original:[original,addition].filter(Boolean).join('\n')};
 const background=Object.hasOwn(args,'appendBackground')?append(before.background,args.appendBackground):Object.hasOwn(args,'background')?args.background:before.background;const preferences=Object.hasOwn(args,'appendPreferences')?append(before.preferences,args.appendPreferences):Object.hasOwn(args,'preferences')?args.preferences:before.preferences;if(background.length>20000||preferences.length>20000)throw Error('群背景或偏好超过长度限制');
 const entry={...(existing||{app:scope.app,chat:scope.chat,membersMode:config.groupAccessDefault||'all',admins:[],members:[],bots:[]}),background,preferences};
 const next={...config,groupAccess:[...(config.groupAccess||[]).filter(g=>g.app!==scope.app||g.chat!==scope.chat),entry]},expected=current(next,scope.app,scope.chat);try{save(next)}catch{return {updated:false,verification:'unverified',message:'保存状态未确认，请先核查，不要重复操作'}}
 let verification='unverified';try{if(current(load(),scope.app,scope.chat).version===expected.version)verification='verified'}catch{}return {updated:true,...expected,verification,...(verification==='unverified'?{message:'保存回执已收到，但回读未确认，请先核查，不要重复操作'}:{})};
}
