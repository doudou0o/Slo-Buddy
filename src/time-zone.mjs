export function validTimeZone(zone){if(typeof zone!=='string'||!zone||zone.length>100)return false;try{new Intl.DateTimeFormat('en',{timeZone:zone});return true}catch{return false}}
// Legacy installations retain their historic default; new installations
// follow the host unless an instance or group explicitly selects a zone.
export function resolveTimeZone(config,{app='',chat='',chatType='',override=''}={}){const group=chatType==='group'?config.groupAccess?.find(g=>g.app===app&&g.chat===chat):null;const zone=override||group?.timezone||config.timezone||((config.schemaVersion===undefined||config.schemaVersion===1)?'Asia/Shanghai':Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');if(!validTimeZone(zone))throw Error('时区无效');return zone;}
