import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {documentCreateIntent} from '../src/document-create-intent.mjs';
test('creation intent survives restart and blocks duplicate creation until the matching document is verified',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'buddy-create-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const first=documentCreateIntent(root,'app','chat');first.begin('title','folder');assert.throws(()=>documentCreateIntent(root,'app','chat').begin('title','folder'),/禁止重复/);
 assert.equal(documentCreateIntent(root,'app','chat').pending().document_id,undefined);first.record({document_id:'doc',url:'url'});
 const resumed=documentCreateIntent(root,'app','chat');assert.equal(resumed.pending().document_id,'doc');assert.throws(()=>resumed.clear('other'),/不匹配/);resumed.clear('doc');assert.equal(resumed.pending(),null);resumed.begin('new','folder');
});
test('operator may clear an unresolved intent only when it has no known document ID',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'buddy-create-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const intent=documentCreateIntent(root,'app','chat');intent.begin('title','folder');intent.clearConfirmedAbsent();assert.equal(intent.pending(),null);intent.begin('title','folder');intent.record({document_id:'doc'});assert.throws(()=>intent.clearConfirmedAbsent(),/含文档 ID/);assert.equal(intent.pending().document_id,'doc');
});
test('creation intents are scoped to app and conversation',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'buddy-create-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 documentCreateIntent(root,'a','chat').begin('a','folder');assert.equal(documentCreateIntent(root,'a','other').pending(),null);assert.equal(documentCreateIntent(root,'b','chat').pending(),null);
});
