import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
function list(config,app,chat){return config.groupAccess?.find(g=>g.app===app&&g.chat===chat)?.ownerReviewFiles||[];}
export function ownerReviewSourceNames(config,app,chat){return list(config,app,chat).map(x=>x.name);}
export function readOwnerReviewSource(config,app,chat,name){
 const matches=list(config,app,chat).filter(x=>x.name===name);if(matches.length!==1)throw Error('该群未授权此本人资料');const file=matches[0].path;if(!path.isAbsolute(file)||fs.realpathSync(file)!==file)throw Error('本人资料路径无效');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>65536)throw Error('本人资料文件无效或过大');const data=fs.readFileSync(fd),after=fs.fstatSync(fd);if(data.length!==st.size||st.size!==after.size||st.mtimeMs!==after.mtimeMs||st.ctimeMs!==after.ctimeMs||fs.realpathSync(file)!==file)throw Error('本人资料在读取期间变化');const content=data.toString('utf8');if(content.includes('\0')||/\bsk-[A-Za-z0-9_-]{8,}\b|\b(?:api[_-]?key|authorization|token|password|secret|database_url)\s*[:=]|\bbearer\s+[A-Za-z0-9._~-]{8,}/i.test(content))throw Error('本人资料含敏感凭证或不是文本');return {name,content,version:crypto.createHash('sha256').update(JSON.stringify([matches[0],content])).digest('hex')};}finally{fs.closeSync(fd)}
}
