import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
function entries(config,app,chat){return config.groupAccess?.find(g=>g.app===app&&g.chat===chat)?.localSkillDirectories||[];}
export function localSkillCatalog(config,app,chat){return entries(config,app,chat).map(directory=>({name:path.basename(directory)}));}
// Include the readable instructions themselves, so editing a skill during a
// request invalidates the request just like changing the authorization list.
export function localSkillVersion(config,app,chat){
 const dirs=entries(config,app,chat),scripts=allowedGroupLocalScripts(config,app,chat),hash=crypto.createHash('sha256').update(JSON.stringify([dirs,scripts]));let count=0;
 for(const base of dirs){
  const name=path.basename(base),files=['SKILL.md'];
  const walk=(dir,relative,depth)=>{
   if(depth>8)throw Error('Skill 参考资料目录过深');
   for(const item of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
    const rel=relative+'/'+item.name;
    if(item.isDirectory()&&/^[a-zA-Z0-9_-]+$/.test(item.name))walk(path.join(dir,item.name),rel,depth+1);
    else if(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.md$/.test(item.name))files.push(rel);
   }
  };
  const refs=path.join(base,'references');if(fs.existsSync(refs)){if(fs.lstatSync(refs).isSymbolicLink()||!fs.statSync(refs).isDirectory())throw Error('Skill 参考资料目录无效');walk(refs,'references',0);}
  for(const file of files){if(++count>256)throw Error('Skill 参考资料过多');const value=readGroupLocalSkill(config,app,chat,name,file);hash.update(JSON.stringify([name,file,value.instructions]));}
 }
 for(const item of scripts)hash.update(JSON.stringify([item,readGroupLocalScript(config,app,chat,item.skill,item.script)]));
 return hash.digest('hex');
}
export function allowedGroupLocalScripts(config,app,chat){return config.groupAccess?.find(g=>g.app===app&&g.chat===chat)?.localSkillScripts||[];}
export function readGroupLocalScript(config,app,chat,name,relative){
 if(!allowedGroupLocalScripts(config,app,chat).some(x=>x.skill===name&&x.script===relative)||!/^scripts\/[a-zA-Z0-9_-]+\.py$/.test(relative))throw Error('当前群未授权此 Skill 脚本');
 const matches=entries(config,app,chat).filter(dir=>path.basename(dir)===name);if(matches.length!==1)throw Error('当前群未授权此 Skill');const base=matches[0];
 if(!path.isAbsolute(base)||fs.realpathSync(base)!==base||!fs.statSync(base).isDirectory())throw Error('Skill 目录无效');
 const target=path.join(base,relative);if(fs.realpathSync(target)!==target)throw Error('Skill 脚本不能通过软链接访问');
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>65536)throw Error('Skill 脚本无效或超过 64 KiB');const data=fs.readFileSync(fd),after=fs.fstatSync(fd);if(data.length>65536||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs||fs.realpathSync(target)!==target)throw Error('Skill 脚本在读取期间发生变化');return data.toString('utf8')}finally{fs.closeSync(fd)}
}
export function readGroupLocalSkill(config,app,chat,name,relative='SKILL.md'){
 if(typeof name!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(name))throw Error('Skill 名称无效');
 const matches=entries(config,app,chat).filter(dir=>path.basename(dir)===name);if(matches.length!==1)throw Error('当前群未授权此 Skill');
 if(relative!=='SKILL.md'&&!/^references\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.md$/.test(relative))throw Error('仅允许读取 Skill 说明和 Markdown 参考资料');
 const base=matches[0];if(!path.isAbsolute(base)||fs.realpathSync(base)!==base||!fs.statSync(base).isDirectory())throw Error('Skill 目录必须为实际路径，不能含软链接');
 const target=path.join(base,relative);const real=fs.realpathSync(target);if(!real.startsWith(base+path.sep)||real!==target)throw Error('Skill 文件不能通过软链接访问');
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>65536)throw Error('Skill 文件无效或超过 64 KiB');const data=fs.readFileSync(fd);const after=fs.fstatSync(fd);if(data.length>65536||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs||fs.realpathSync(target)!==target)throw Error('Skill 文件在读取期间发生变化');return {name,file:relative,instructions:data.toString('utf8')};}finally{fs.closeSync(fd);}
}
