import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {backupRoots,verifyRoots,restoreRoots} from '../scripts/multi-root-backup.mjs';
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'everbuddy-roots-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const app=path.join(dir,'app'),central=path.join(dir,'central');fs.mkdirSync(app);fs.mkdirSync(central);fs.mkdirSync(path.join(app,'node_modules'));fs.mkdirSync(path.join(central,'skills'));fs.writeFileSync(path.join(app,'data.json'),'state');fs.writeFileSync(path.join(app,'node_modules/pkg'),'dependency');fs.writeFileSync(path.join(central,'skills/skill.md'),'skill');fs.symlinkSync(path.join(central,'skills'),path.join(app,'skills'));fs.symlinkSync(path.join(app,'node_modules/pkg'),path.join(app,'dep-link'));return {dir,app,central,roots:{app,central}}}
test('multiple roots restore cross-root links without exposing original data or overwriting',t=>{
 const {dir,roots,app}=fixture(t),backup=path.join(dir,'backup'),dest=path.join(dir,'restored');
 assert.deepEqual(backupRoots({roots,destination:backup,excluded:{app:['node_modules']},quiesced:true}),{files:2,links:2,directories:1});
 assert.equal(verifyRoots(backup).files.length,2);assert.equal(restoreRoots(backup,dest).missingLinkTargets,1);
 assert.equal(fs.readFileSync(path.join(dest,'app/skills/skill.md'),'utf8'),'skill');assert.equal(fs.realpathSync(path.join(dest,'app/skills')),fs.realpathSync(path.join(dest,'central/skills')));
 assert.equal(fs.existsSync(path.join(dest,'app/dep-link')),false);assert.equal(fs.readFileSync(path.join(app,'data.json'),'utf8'),'state');assert.throws(()=>restoreRoots(backup,dest),/目标已存在/);
});
test('refuses active service, overlapping roots, unknown symlinks, and lack of quiescence',t=>{
 const {dir,roots,app}=fixture(t);const config={roots,destination:path.join(dir,'backup')};assert.throws(()=>backupRoots(config),/排空/);
 const lock=path.join(dir,'lock');fs.writeFileSync(lock,String(process.pid));assert.throws(()=>backupRoots({...config,serviceLock:lock,quiesced:true}),/运行/);
 assert.throws(()=>backupRoots({...config,roots:{app,nested:path.join(app,'node_modules')},quiesced:true}),/重叠/);
 fs.symlinkSync(dir,path.join(app,'escape'));assert.throws(()=>backupRoots({...config,quiesced:true}),/链接目标/);
});
test('detects tampering, unexpected files and malicious manifest paths',t=>{
 const {dir,roots}=fixture(t),backup=path.join(dir,'backup');backupRoots({roots,destination:backup,quiesced:true});
 fs.writeFileSync(path.join(backup,'data/app/data.json'),'changed');assert.throws(()=>verifyRoots(backup),/校验失败/);
 const backup2=path.join(dir,'backup2');backupRoots({roots,destination:backup2,quiesced:true});fs.writeFileSync(path.join(backup2,'data/app/extra'),'extra');assert.throws(()=>verifyRoots(backup2),/清单外/);
 const backup3=path.join(dir,'backup3');backupRoots({roots,destination:backup3,quiesced:true});const manifest=path.join(backup3,'manifest.json');const m=JSON.parse(fs.readFileSync(manifest));m.links[0].targetPath='../escape';fs.writeFileSync(manifest,JSON.stringify(m));assert.throws(()=>restoreRoots(backup3,path.join(dir,'bad-restore')),/链接目标/);
});

test('rejects symlink substitution in the backup data tree',t=>{
 const {dir,roots}=fixture(t),backup=path.join(dir,'backup');backupRoots({roots,destination:backup,quiesced:true});
 fs.renameSync(path.join(backup,'data'),path.join(backup,'real-data'));fs.symlinkSync(path.join(backup,'real-data'),path.join(backup,'data'));
 assert.throws(()=>verifyRoots(backup),/不安全/);
});

test('does not restore a stale service lock',t=>{
 const {dir,roots,app}=fixture(t),lock=path.join(app,'service.lock');fs.writeFileSync(lock,'99999999');const backup=path.join(dir,'backup'),dest=path.join(dir,'restore');
 backupRoots({roots,destination:backup,serviceLock:lock,quiesced:true});restoreRoots(backup,dest);assert.equal(fs.existsSync(path.join(dest,'app/service.lock')),false);
});
test('dangling links are quarantined only when explicitly requested and never recreated',t=>{
 const {dir,roots,app}=fixture(t),link=path.join(app,'dangling'),target='/missing/private-target',backup=path.join(dir,'backup'),dest=path.join(dir,'restore');fs.symlinkSync(target,link);assert.throws(()=>backupRoots({roots,destination:path.join(dir,'strict'),quiesced:true}));const result=backupRoots({roots,destination:backup,quiesced:true,quarantineDanglingLinks:true});assert.equal(result.quarantinedLinks,1);assert.equal(verifyRoots(backup).unresolvedLinks.length,1);const restored=restoreRoots(backup,dest);assert.equal(restored.quarantinedLinks,1);assert.equal(fs.existsSync(path.join(dest,'app/dangling')),false);assert.equal(JSON.parse(fs.readFileSync(path.join(dest,'unresolved-links.json'))).links[0].target,target);
 const file=path.join(backup,'manifest.json'),manifest=JSON.parse(fs.readFileSync(file));manifest.unresolvedLinks[0].path='../escape';fs.writeFileSync(file,JSON.stringify(manifest));assert.throws(()=>verifyRoots(backup),/无效/);
});
test('refuses a symlink replaced while its target is resolved',t=>{const {dir,roots,app,central}=fixture(t),link=path.join(fs.realpathSync(app),'skills'),realpath=fs.realpathSync;let changed=false;fs.realpathSync=function(p,...args){const result=realpath.call(fs,p,...args);if(p===link&&!changed){changed=true;fs.unlinkSync(link);fs.symlinkSync(central,link)}return result};try{assert.throws(()=>backupRoots({roots,destination:path.join(dir,'backup'),quiesced:true}),/链接在备份期间发生变化/);assert.equal(changed,true)}finally{fs.realpathSync=realpath}});
test('source recheck detects additions, removals and content changes after copying',async t=>{const {verifySourceState}=await import('../scripts/multi-root-backup.mjs'),{dir,roots,app}=fixture(t),backup=path.join(dir,'source-check');backupRoots({roots,destination:backup,quiesced:true});const manifest=verifyRoots(backup);assert.doesNotThrow(()=>verifySourceState({roots,manifest}));const file=path.join(app,'data.json');fs.writeFileSync(file,'changed');assert.throws(()=>verifySourceState({roots,manifest}),/变化/);fs.writeFileSync(file,'state');fs.writeFileSync(path.join(app,'new-file'),'new');assert.throws(()=>verifySourceState({roots,manifest}),/变化/);fs.unlinkSync(path.join(app,'new-file'));fs.unlinkSync(file);assert.throws(()=>verifySourceState({roots,manifest}),/变化/);});
test('source recheck detects changed symlink destinations but ignores excluded files',async t=>{const {verifySourceState}=await import('../scripts/multi-root-backup.mjs'),{dir,roots,app}=fixture(t),backup=path.join(dir,'check-links');backupRoots({roots,destination:backup,excluded:{app:['node_modules']},quiesced:true});const manifest=verifyRoots(backup);fs.writeFileSync(path.join(app,'node_modules/pkg'),'changed but excluded');assert.doesNotThrow(()=>verifySourceState({roots,manifest}));fs.unlinkSync(path.join(app,'skills'));fs.symlinkSync(path.join(roots.central,'skills/skill.md'),path.join(app,'skills'));assert.throws(()=>verifySourceState({roots,manifest}),/变化/);});
