import fs from 'node:fs';
import path from 'node:path';
import {localDate} from './private-day-history.mjs';
export function visiblePostText(raw){
 try{const body=JSON.parse(raw),post=Array.isArray(body.content)?body:body.zh_cn||body.en_us||Object.values(body).find(x=>Array.isArray(x?.content));if(!post||!Array.isArray(post.content))return '';const lines=[];if(typeof post.title==='string'&&post.title)lines.push(post.title);for(const row of post.content){if(!Array.isArray(row))return '';let line='';for(const item of row)if(['text','a'].includes(item?.tag)&&typeof item.text==='string')line+=item.text;lines.push(line)}return lines.join('\n');}catch{return ''}
}

export function archiveDirectMessage({messageId, text='', messageType='text', rawContent='', timestamp=Date.now()}, {directory:root,timeZone}={}) {
 if(messageType==='post'&&typeof text==='string'&&!text.trim()&&typeof rawContent==='string')text=visiblePostText(rawContent);
 const media=['image','file','post'].includes(messageType);if (!messageId || typeof text !== 'string' || (!text.trim()&&!media)) return;
 if(!root||!timeZone)throw Error('私聊归档目录或时区未配置');
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Singapore',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(timestamp));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('无法确定私聊日期');
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 const localTimezone=timeZone;const record={version:1,source:'agent-july-feishu-direct',message_id:messageId,at:new Date(timestamp).toISOString(),local_date:localDate(timestamp,localTimezone),local_timezone:localTimezone,text,message_type:messageType,...(media&&typeof rawContent==='string'?{raw_content:rawContent}:{})};
 fs.appendFileSync(path.join(root,date+'.jsonl'),JSON.stringify(record)+'\n',{mode:0o600});
}
