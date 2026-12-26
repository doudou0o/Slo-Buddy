import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {validate,root} from '../src/config.mjs';
const sample=JSON.parse(fs.readFileSync(root+'/config/buddy.example.json','utf8'));
const job={id:'daily-fortune',type:'bazi-daily',app:sample.apps[0].id,chatId:'oc_example',ownerId:'ou_example',prompt:'每日条件运势',enabled:true,cron:'0 7 * * *',timezone:'Asia/Shanghai',mentions:['ou_example']};
const config=patch=>({...structuredClone(sample),schedules:[{...job,...patch}]});
test('fortune job validates and rejects ambiguous owner, timezone, mentions and topic',()=>{assert.doesNotThrow(()=>validate(config({})));for(const patch of [{ownerId:undefined},{timezone:'UTC'},{mentions:['ou_other']},{topicId:'thread'}])assert.throws(()=>validate(config(patch)));});
