// Only the runtime passes a verified clue subject here; the model cannot choose mention IDs.
export function companionshipMessage(target,text,contact){
 if(target.type!=='group'||contact?.kind!=='clue-followup')return text;
 if(typeof contact.subject!=='string'||!/^ou_[A-Za-z0-9]+$/.test(contact.subject))throw Error('线索来源人物缺少有效的飞书身份，停止主动联系');
 if(typeof text!=='string'||/<\/?at\b|@/i.test(text))throw Error('主动消息正文不可自行指定提及对象');
 return '<at user_id="'+contact.subject+'"></at> '+text;
}
