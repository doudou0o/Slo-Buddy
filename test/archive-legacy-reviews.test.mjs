import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {archiveLegacyReviews, verifyLegacyReviewArchive} from '../scripts/archive-legacy-reviews.mjs';

test('archives all records privately without exposing or reactivating a pending review', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'everbuddy-review-')); t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const source = path.join(dir,'old.json'), destination = path.join(dir,'archive.json');
  const records = {privateId:{state:'pending',content:'private draft',reminder:{action:'create'}}, done:{state:'sent'}};
  fs.writeFileSync(source, JSON.stringify(records));
  const result = archiveLegacyReviews(source,destination), archive = JSON.parse(fs.readFileSync(destination));
  assert.deepEqual(result.states,{pending:1,sent:1}); assert.doesNotMatch(JSON.stringify(result),/privateId|private draft/);
  assert.equal(archive.action,'manual-reconciliation-only'); assert.deepEqual(JSON.parse(Buffer.from(archive.sourceBase64,'base64')),records); assert.deepEqual(verifyLegacyReviewArchive(destination),result);
  assert.equal(fs.statSync(destination).mode & 0o077,0); assert.throws(()=>archiveLegacyReviews(source,destination),/EEXIST/);
  assert.deepEqual(JSON.parse(fs.readFileSync(source)),records);
  archive.sourceBase64=Buffer.from('{}').toString('base64'); fs.writeFileSync(destination,JSON.stringify(archive)); assert.throws(()=>verifyLegacyReviewArchive(destination),/校验失败/);
});
test('rejects invalid records and source symlinks before creating archive', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'everbuddy-review-')); t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const source=path.join(dir,'old'), link=path.join(dir,'link'), destination=path.join(dir,'archive');
  fs.writeFileSync(source,'[]'); fs.symlinkSync(source,link);
  assert.throws(()=>archiveLegacyReviews(link,destination)); assert.throws(()=>archiveLegacyReviews(source,destination),/结构无效/); assert.equal(fs.existsSync(destination),false);
});
