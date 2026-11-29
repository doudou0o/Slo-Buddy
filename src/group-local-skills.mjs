import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
function entries(config,app,chat){return config.groupAccess?.find(g=>g.app===app&&g.chat===chat)?.localSkillDirectories||[];}
export function localSkillCatalog(config,app,chat){return entries(config,app,chat).map(directory=>({name:path.basename(directory)}));}
export function localSkillVersion(config,app,chat){return crypto.createHash('sha256').update(JSON.stringify(entries(config,app,chat))).digest('hex');}
export function readGroupLocalSkill(config,app,chat,name,relative='SKILL.md'){
 if(typeof name!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(name))throw Error('Skill 名称无效');
 const matches=entries(config,app,chat).filter(dir=>path.basename(dir)===name);if(matches.length!==1)throw Error('当前群未授权此 Skill');
 if(relative!=='SKILL.md'&&!/^references\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.md$/.test(relative))throw Error('仅允许读取 Skill 说明和 Markdown 参考资料');
 const base=matches[0];if(!path.isAbsolute(base)||fs.realpathSync(base)!==base||!fs.statSync(base).isDirectory())throw Error('Skill 目录必须为实际路径，不能含软链接');
 const target=path.join(base,relative);const real=fs.realpathSync(target);if(!real.startsWith(base+path.sep)||real!==target)throw Error('Skill 文件不能通过软链接访问');
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>65536)throw Error('Skill 文件无效或超过 64 KiB');const data=fs.readFileSync(fd);const after=fs.fstatSync(fd);if(data.length>65536||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs||fs.realpathSync(target)!==target)throw Error('Skill 文件在读取期间发生变化');return {name,file:relative,instructions:data.toString('utf8')};}finally{fs.closeSync(fd);}
}
