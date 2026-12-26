import test from 'node:test';
import assert from 'node:assert/strict';
import {loadConfig} from '../src/config.mjs';
import {authorizeTool} from '../src/tool-authorization.mjs';

test('personal tools respect pairing, group skills and interactive human scope',()=>{
 const context={appId:'main',chatType:'group',chatId:'group',senderType:'user',senderId:'user',owner:true};
 const group={app:'main',chat:'group',membersMode:'all',admins:[],bots:[],skills:['meihua-divination','desktop-codex','bazi-daily']};
 const settings={...loadConfig(),groupAccess:[group]};
 const call=(name,patch={})=>authorizeTool(settings,{...context,...patch},name);
 for(const name of ['get_daily_fortune','submit_desktop_task','get_desktop_task','cast_meihua']){
  assert.doesNotThrow(()=>call(name));
  assert.throws(()=>call(name,{scheduled:true}));
  assert.throws(()=>call(name,{senderType:'bot'}));
  if(name==='cast_meihua')assert.doesNotThrow(()=>call(name,{owner:false}));
  else assert.throws(()=>call(name,{owner:false}));
 }
 group.skills=[];
 for(const name of ['get_daily_fortune','submit_desktop_task','get_desktop_task','cast_meihua'])assert.throws(()=>call(name),/未授权此技能/);
});
