import {spawnSync} from 'node:child_process';

// The authenticated Feishu WS dispatcher supplies the event; never expose an HTTP endpoint.
export function handleNewsRadarFeedback(raw,{settings,users,run=spawnSync}={}) {
  const event=raw?.event||raw;
  if(!event?.action?.value?.radar_token)return null;
  const fail=content=>({toast:{type:'error',content}});
  if(!settings?.enabled)return fail('新闻反馈尚未启用');
  const owner=event.operator?.open_id;
  if(!Array.isArray(users)||!users.includes(owner))return fail('仅雷达所有者可以调整兴趣');
  if(typeof settings.python!=='string'||typeof settings.script!=='string')return fail('新闻反馈配置不完整');
  try {
    const result=run(settings.python,[settings.script,'feedback'],{
      input:JSON.stringify({event,users:[owner]}),encoding:'utf8',timeout:1800,maxBuffer:16000,
      windowsHide:true,env:{...process.env},shell:false});
    if(result.status!==0)return fail('反馈暂未保存，请稍后重试');
    const response=JSON.parse(result.stdout);
    if(!response.toast)return fail('反馈响应异常');
    return response;
  } catch {return fail('反馈暂未保存，请稍后重试');}
}
