import fs from 'node:fs';
import path from 'node:path';

// Explicit existing directories must identify exactly one group; never create,
// copy or silently fall back when a configured binding is unavailable.
export function groupWorkspaceBinding(config,appId,chatId){
 const groups=config.groupAccess||[];
 const entry=groups.find(group=>group.app===appId&&group.chat===chatId);
 if(!entry?.workspaceDirectory)return null;
 const directories=groups.filter(group=>group.workspaceDirectory).map(group=>{
  const directory=group.workspaceDirectory;
  if(typeof directory!=='string'||!path.isAbsolute(directory)||directory===path.parse(directory).root||path.normalize(directory)!==directory||/[\r\n\0]/.test(directory))throw Error('群工作目录无效');
  const actual=fs.realpathSync(directory);if(actual!==directory||!fs.statSync(directory).isDirectory())throw Error('群工作目录不存在或包含软链接');
  return {group,directory};
 });
 for(let i=0;i<directories.length;i++)for(let j=i+1;j<directories.length;j++){
  const a=directories[i].directory,b=directories[j].directory;
  if(a===b||a.startsWith(b+path.sep)||b.startsWith(a+path.sep))throw Error('群工作目录不能重叠');
 }
 return directories.find(x=>x.group===entry).directory;
}
