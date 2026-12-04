// Recheck live membership and exact job after generation, immediately before send.
export function proactiveStillAuthorized(job,{app,apps,config,expectedGroupRule}){
 if(!job||apps.get(job.app)!==app||!config.apps?.some(a=>a.id===job.app&&a.enabled)||!app?.store?.data?.groups?.includes(job.chatId)||!app.store.data.users?.length)return false;
 const rule=config.groupAccess?.find(g=>g.app===job.app&&g.chat===job.chatId)||null;if(expectedGroupRule!==undefined&&JSON.stringify(rule)!==JSON.stringify(expectedGroupRule))return false;
 const live=config.schedules?.find(j=>j.id===job.id);return Boolean(live?.enabled&&live.type==='proactive'&&JSON.stringify(live)===JSON.stringify(job));
}
