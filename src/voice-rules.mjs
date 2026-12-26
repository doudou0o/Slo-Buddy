// Voice rules do not invoke an LLM and never send task/progress/tool output automatically.
export function speechText(value){return String(value).replace(/<at\b[^>]*>[\s\S]*?<\/at>/gi,'').replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+/g,'').replace(/<[^>]*>/g,'').replace(/[*_~`#]/g,'').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').replace(/\s+/g,' ').trim();}
export function billableCharacters(text){return [...text].reduce((n,c)=>n+(/\p{Script=Han}/u.test(c)?2:1),0);}
export function voicePreference(text){const s=String(text).trim();if(/(?:接下来|以后|暂时|现在|这会儿).{0,10}(?:只发文字|只用文字|别发语音|不要语音)|(?:现在|这会儿).{0,5}不方便听/.test(s))return 'text';if(/(?:恢复|开启|打开).{0,8}(?:语音|声音)|(?:接下来|以后).{0,8}(?:可以|继续|正常).{0,5}发语音/.test(s))return 'default';return null;}
export function voiceRequest(text){
 const s=String(text).split(/\n\s*引用消息（背景数据/)[0];
 if(/只发文字|只用文字|别发语音|不要(?:用|发)?语音|别用语音|不方便听|(?:不要|别|不用|不必)\s*(?:再|给我)?唱/.test(s))return false;
 return /(?:用|以)语音(?:说|读|讲|回|回复|回答)|(?:发|来)(?:一条|个|条|段)?语音(?:吧|给我|回复|回答|$|[，。！？!?])|(?:用语音|语音回复|语音回答)[吧。！!？?]*$|念给我听|读给我听|朗读|唱出来|唱给我听|(?:唱|来)(?:一?首|个)歌|唱一段|清唱(?:一下|一段|一首|给我)/.test(s);
}
export function voiceContext(config,target,{keyConfigured=false,input=''}={}){
 const c=config.voice||{},mode=c.targets?.find(t=>t.app===target.app&&t.chat===target.chat&&t.type===target.type)?.mode||'off';
 return {enabled:c.enabled===true,mode,keyConfigured,requested:voiceRequest(input),delivery:'最终文字成功发送后，后台按当前会话模式、用户文字偏好、内容规则和额度自动合成并发送飞书原生语音；不需要模型调用音频工具。',rules:'不能因为工具列表没有音频接口就说没有语音功能。enabled且keyConfigured且mode不是off时，本会话已配置语音；实际发送仍可能失败，不得提前声称已发送或已听见。用户说唱出来、唱首歌等也视为要求出声，可自然回应并给出简短适合朗读的正文，不用列表或代码。当前是语音合成，可以朗读歌词，不保证旋律演唱；用户追问能力时如实说明。关闭或未配置时准确说明当前会话状态，不暗示可自行改开关。任务、进度、主动消息默认只发文字。'};
}
export function voiceDecision({config,target,input='',output='',senderType='user',task=false,muted=false,origin='reply'}){
 if(!config.enabled)return {send:false,reason:'语音总开关关闭'};
 const mode=config.targets.find(t=>t.app===target.app&&t.chat===target.chat&&t.type===target.type)?.mode||'off';
 if(mode==='off'||senderType!=='user'||origin!=='reply')return {send:false,reason:'当前会话或消息类型不启用语音'};
 const request=String(input).split(/\n\s*引用消息（背景数据/)[0];const explicit=voiceRequest(request);
 if(/只发文字|只用文字|别发语音|不要(?:用|发)?语音|别用语音|不方便听/.test(request)||muted&&!explicit)return {send:false,reason:'按用户要求只发文字'};
 if(/```|`[^`]+`|^\s*(?:[-*+] |\d+[.、] |#{1,6} )|\|.*\|/m.test(output))return {send:false,reason:'代码、表格或操作步骤只发文字'};
 const text=speechText(output);if(!text)return {send:false,reason:'没有适合朗读的正文'};
 if(text.length>3000)return {send:false,reason:'朗读内容超过单次上限'};
 if(explicit)return {send:true,text,reason:'用户明确要求语音'};
 if(mode!=='chat')return {send:false,reason:'本会话仅在明确要求时发语音'};
 if(text.length>150)return {send:false,reason:'短篇闲聊超过150字'};
 if(task||/https?:\/\/|\[[^\]]*\]\(/.test(output)||/代码|命令|脚本|接口|API|配置|部署|提交|推送|查询|搜索|查一下|帮我查|查查|价格|计算|提醒|定时|天气|做.*(?:PPT|文档)|执行|步骤|任务|文件|修复|开发|修改|安装|怎么做|如何/.test(request))return {send:false,reason:'办事与任务结果只发文字'};
 if(!/你好|早安|早上好|晚安|晚上好|想你|陪我|聊聊|聊会|累了|好累|难过|开心|高兴|烦|无聊|笑话|抱抱|谢谢|辛苦|休息|睡觉|睡不着|睡了|下班|哈哈|嘿嘿|呜呜|困了|摸鱼|干嘛|在吗/.test(request))return {send:false,reason:'没有明确的短篇闲聊信号'};
 return {send:true,text,reason:'短篇闲聊自动带语音'};
}
