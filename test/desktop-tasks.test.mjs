import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DesktopTasks} from '../src/desktop-tasks.mjs';

const context = {owner: true, senderId: 'owner', senderType: 'user', sourceId: 'msg1', scope: {app: 'slo', chat: 'group', topic: 'topic', type: 'group'}};
function fixture(t, dispatch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slo-desktop-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.mkdirSync(path.join(dir, '.private'));
  fs.writeFileSync(path.join(dir, '.private/desktop-bridge.json'), JSON.stringify({enabled: true, bindings: {'slo:group': '01a19ceb-67b9-7260-b0bb-31b3e09d1544'}}));
  return new DesktopTasks(dir, {dispatch});
}
test('concurrent retry dispatches once, persists and accepts only matching result', async t => {
  let calls = 0;
  const bridge = fixture(t, async () => {calls++; return 'Queued message test';});
  const args = {request: '读取仓库名'};
  const [a,b] = await Promise.all([bridge.run(context,'submit',args), bridge.run(context,'submit',args)]);
  assert.equal(calls,1); assert.equal(a.id,b.id); assert.equal(a.status,'queued');
  const restarted = new DesktopTasks(path.dirname(path.dirname(bridge.dir)));
  assert.equal((await restarted.run(context,'status',{id:a.id})).status,'queued');
  const task = JSON.parse(fs.readFileSync(path.join(bridge.dir,a.id+'.json')));
  const result = {id:a.id,token:task.token,status:'waiting_user',summary:'需要登录',evidence:'登录页面可见'};
  fs.writeFileSync(path.join(bridge.dir,a.id+'.result.json'),JSON.stringify(result));
  assert.equal((await bridge.run(context,'status',{id:a.id})).status,'waiting_user');
  result.token = 'other';
  fs.writeFileSync(path.join(bridge.dir,a.id+'.result.json'),JSON.stringify(result));
  await assert.rejects(bridge.run(context,'status',{id:a.id}), /不匹配/);
});
test('owner, scope and binding checks reject unauthorized calls',async t=>{
  const bridge = fixture(t,async()=> 'Queued message');
  for (const patch of [{owner:false},{scheduled:true},{senderType:'bot'}]) {
    assert.throws(()=>bridge.run({...context,...patch},'submit',{request:'read'}));
  }
  const result = await bridge.run(context,'submit',{request:'read'});
  for(const patch of [{senderId:'other'},{scope:{...context.scope,topic:'other'}},{scope:{...context.scope,chat:'other'}}]) {
    await assert.rejects(bridge.run({...context,...patch},'status',{id:result.id}),/没有该/);
  }
  await assert.rejects(bridge.run({...context,sourceId:'next',scope:{...context.scope,chat:'other'}},'submit',{request:'read'}),/未绑定/);
  await assert.rejects(bridge.run(context,'status',{id:'../../secret'}),/无效/);
});
test('ambiguous dispatch is retained across retries without a second side effect',async t=>{
  let calls=0;
  const bridge=fixture(t,async()=>{calls++;throw Error('timeout after sending');});
  const a=await bridge.run(context,'submit',{request:'read'});
  assert.equal(a.status,'dispatch_unknown');
  assert.equal((await bridge.run(context,'submit',{request:'read'})).id,a.id);
  assert.equal(calls,1);
});
