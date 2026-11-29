import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
// Aggregate only: never print message text, thread IDs, recipients, credentials or paths.
export function recoveryInventory(state){
 const statuses=new Set(['pending','running','interrupted','needs_review','expired','exhausted','completed','failed','cancelled','superseded']);
 const counts=key=>{const source=state?.[key];if(source===undefined)return {};if(!source||typeof source!=='object'||Array.isArray(source))throw Error('旧任务队列结构无效');const out={};for(const job of Object.values(source)){const status=statuses.has(job?.status)?job.status:'unknown';out[status]=(out[status]||0)+1;}return out;};
 return {feishu:counts('quotaRetries'),codex:counts('codexAppRetries'),action:'仅盘点；未恢复、调度或执行任何任务。中断和有副作用的任务需先核对。'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const file=process.argv[2];if(!file||process.argv.length!==3)throw Error('用法：node scripts/inspect-legacy-recovery.mjs <状态文件>');const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>50*1024*1024)throw Error('状态文件无效或过大');console.log(JSON.stringify(recoveryInventory(JSON.parse(fs.readFileSync(fd,'utf8'))),null,2));}finally{fs.closeSync(fd)}}
