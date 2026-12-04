import fs from 'node:fs';
import path from 'node:path';

// Host observations are private unless their complete scope is demonstrably in
// the current group's workspaces. Unknown/incomplete operations stay private.
export function groupScopedChanges(changes,workingDirectory,groupDirectory){
 if(!Array.isArray(changes)||!changes.length)return false;
 try{
  const roots=[workingDirectory,groupDirectory].map(value=>fs.realpathSync(value));
  return changes.every(change=>{
   if(typeof change?.path!=='string'||!change.path)return false;
   let target=path.resolve(workingDirectory,change.path);const suffix=[];
   while(!fs.existsSync(target)){
    try{if(fs.lstatSync(target).isSymbolicLink())return false}catch(error){if(error.code!=='ENOENT')return false}
    const parent=path.dirname(target);if(parent===target)return false;suffix.unshift(path.basename(target));target=parent;
   }
   const stat=fs.statSync(target);if(stat.isFile()&&stat.nlink!==1)return false;
   const resolved=path.resolve(fs.realpathSync(target),...suffix);
   return roots.some(root=>resolved.startsWith(root+path.sep));
  });
 }catch{return false}
}
export function createGroupOwnerProvenance({workingDirectory,groupDirectory,safeTools=[]}){
 let privateSource=false,completed=false;const pending=new Set();
 return {
  observe(event){
   if(event?.type==='turn.completed'){completed=true;return;}
   if(['turn.failed','error'].includes(event?.type)){privateSource=true;return;}
   const item=event?.item||{},kind=item.type;
   if(!['item.started','item.completed'].includes(event?.type)){if(!['thread.started','turn.started'].includes(event?.type))privateSource=true;return;}
   if(!['agent_message','reasoning','web_search','command_execution','mcp_tool_call','file_change'].includes(kind))privateSource=true;
   if(kind==='command_execution')privateSource=true;
   if(kind==='mcp_tool_call'&&!safeTools.some(entry=>entry.server===item.server&&entry.tool===item.tool))privateSource=true;
   if(kind==='file_change'){
    if(event.type==='item.started'){if(item.id)pending.add(item.id);else privateSource=true;}
    if(!groupScopedChanges(item.changes,workingDirectory,groupDirectory))privateSource=true;
    if(event.type==='item.completed'&&item.id)pending.delete(item.id);
   }
  },
  needsReview(){return !completed||privateSource||pending.size>0;}
 };
}
