import test from 'node:test';
import assert from 'node:assert/strict';
import {handleNewsRadarFeedback as handle} from '../src/news-radar-feedback.mjs';
const raw={operator:{open_id:'owner'},action:{value:{radar_token:'token',radar_action:'more'}}};
test('unrelated card falls through',()=>assert.equal(handle({action:{value:{buddy_card:'x'}}}),null));
test('disabled feature rejects without subprocess',()=>assert.equal(handle(raw).toast.type,'error'));
test('unauthorized click cannot run subprocess',()=>{
 let ran=false;const response=handle(raw,{settings:{enabled:true},users:['other'],run:()=>{ran=true;}});
 assert.equal(ran,false);assert.equal(response.toast.type,'error');
});
test('authorized callback uses fixed script with stdin, no shell',()=>{
 let options;const response=handle(raw,{settings:{enabled:true,python:'/python',script:'/radar.py'},users:['owner'],run:(p,args,o)=>{
  assert.equal(p,'/python');assert.deepEqual(args,['/radar.py','feedback']);options=o;
  return {status:0,stdout:JSON.stringify({toast:{type:'success',content:'ok'}})};
 }});
 assert.equal(response.toast.type,'success');assert.equal(options.shell,false);assert.deepEqual(JSON.parse(options.input).users,['owner']);
});
