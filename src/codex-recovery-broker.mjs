import {requestedRecoveryTime} from './recovery-request-time.mjs';
import {createAppServerClient,discoverQuotaFailedAppThreads} from './codex-app-discovery.mjs';

function deniesRecovery(text){return /(?:不(?!足|够|到)|无需|暂缓|别|取消).{0,12}(?:恢复|继续|续跑|重试|重新|确认|同意)/.test(text)||/(?:停止|暂停)(?:本次|所有|全部|自动)?(?:恢复|继续|续跑|重试)/.test(text)||/(?:^|[，,。.!！\s])(?:不要|不用|不需要|不行|不可以|不同意|无需|暂缓|别|取消|停止|暂停)(?:了)?(?:$|[，,。.!！\s])/.test(text)||/(?:如果|假如|假设|比如).{0,60}(?:恢复|继续|续跑|重试).{0,30}(?:会怎样|怎么样|怎么办|是什么|会发生什么|会不会)/.test(text);}

function ownerApp(context,apps){
 if(!context?.owner||context.senderType!=='user'||context.scope?.type!=='private'||!context.senderId||!context.sourceId)throw Error('只能由已验证的本人私聊发起续跑');
 const app=apps.get(context.scope.app);if(!app||!app.store.data.users.includes(context.senderId)||app.store.data.chats?.[context.scope.chat]?.type!=='p2p')throw Error('本人私聊身份未验证');return app;
}

const safeTitle=value=>{const title=String(value||'未命名会话');return /\bsk-[A-Za-z0-9_-]{8,}|\b(?:api[_-]?key|authorization|token|password|secret)\s*[:=]|\bbearer\s+[A-Za-z0-9._~-]{8,}/i.test(title)?'[名称含敏感信息，请在原会话查看]':title.slice(0,200)};
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function groundedRetry(context,target){
 if(!/^(?:再试试|再试一次|再试下|再尝试一次)[。！!\s]*$/.test(String(context.originalText||''))||!target)return false;
 const history=Array.isArray(context.history)?context.history.slice(-6):[],last=history.at(-1);
 if(last?.sender?.id!=='assistant'||!normalize(last.text).includes(normalize(target))||!/提交(?:续跑|恢复|重试)请求/.test(String(last.text||''))||!/(?:没有确认登记|没有登记|未登记)/.test(String(last.text||'')))return false;
 return history.slice(0,-1).some(m=>m.sender?.id===context.senderId&&/(续跑|继续|恢复|重试|重新)/.test(String(m.text||''))&&!deniesRecovery(String(m.text||'')));
}
function taskHint(text){let s=normalize(String(text).replace(/(?:凌晨|早上|上午|中午|下午|傍晚|晚上|今晚)?\s*\d{1,2}(?:[:：]\d{1,2}|点(?:\d{1,2}分?|半)?)/g,'').replace(/今天|明天|后天/g,''));for(const word of ['codexapp','codex','app','飞书','如果','之后','以后','时候','因为','的话','就','后','的','所有','全部','任务','会话','额度','不足','不够','停止','中断','帮我','我想','请','那个','那些','这条','这个','之前','上次','刚才','现在','直接','麻烦','一下','继续','续跑','恢复','重新','重试','运行','开始','给我','一起','一块','一并','统统','可以吗','好吗','的','和','把','都'])s=s.replaceAll(word,'');return s;}
function feishuCandidates(queue,exclude,ownerId){return Object.values(queue.store.data.quotaRetries||{}).filter(t=>t.event?.sender?.sender_id?.open_id===ownerId).filter(t=>['pending','expired','exhausted','needs_review','interrupted'].includes(t.status)&&t.event?.message?.message_id!==exclude).map(t=>{let text='';try{text=JSON.parse(t.event?.message?.content||'{}').text||''}catch{}return {id:t.event?.message?.message_id,title:String(text)};}).filter(t=>t.id);}

// Model interprets the user's intent; the broker verifies identity, negative
// intent, target grounding and scope before scheduling any side effects.
export async function recoverQuotaTasks(context,{apps,makeClient=createAppServerClient,kick=fn=>setImmediate(fn),clock=Date.now}={},args={}){
 const app=ownerApp(context,apps);
 const text=String(context.originalText||'');
 const followup=groundedRetry(context,String(args.target||'').trim());
 if((!/(恢复|继续|续跑|重试|重新开始|重新运行)/i.test(text)&&!followup)||deniesRecovery(text))throw Error('请在当前私聊明确说明要继续哪些任务');
 const imageTarget=Array.isArray(context.images)&&context.images.length>0&&/(这个|这项|这条|截图|图里|图中)/.test(text)&&!/(所有|全部|一起|一并)/.test(text);
 let scope=args.scope||'both';if(!['both','codex','feishu'].includes(scope))throw Error('未知任务范围');
 const mentionsFeishu=/飞书/i.test(text),mentionsCodex=/(codex|\bapp\b)/i.test(text);if(mentionsFeishu&&!mentionsCodex)scope='feishu';else if(mentionsCodex&&!mentionsFeishu)scope='codex';
 if(imageTarget)scope='codex';
 const notBefore=requestedRecoveryTime(text,{now:context.messageCreatedAt||Date.now(),timezone:context.timezone||'Asia/Shanghai'});if(notBefore&&notBefore<=clock())throw Error('指定的续跑时间已过去，请重新指定');if(notBefore&&scope!=='codex')throw Error('指定时间的续跑目前仅支持单个 Codex App 任务，未启动任务');
 const specified=String(args.target||'').trim();if(specified.length>200)throw Error('任务名称过长');const hint=taskHint(text);let needle=normalize(specified);
 if(needle&&needle.length<2)throw Error('任务名称过短，请再说清楚一点');
 if(needle&&!normalize(text).includes(needle)&&!(hint.length>=2&&needle.includes(hint))&&!imageTarget&&!followup)throw Error('请明确说明要继续的任务名称');
 if(!needle&&/(?:一个|某个|某一|某项|其中一)(?:具体的)?(?:任务|会话)/.test(text))throw Error('请明确说明要继续的任务名称');
 let found={scanned:0,matches:[]};if(scope!=='feishu'){const client=makeClient();try{await client.initialize();found=await discoverQuotaFailedAppThreads(client);}finally{client.close();}}
 let desktopMatches=found.matches,feishuMatches=scope==='codex'?[]:feishuCandidates(app.bot.quotaQueue,context.sourceId,context.senderId);
 if(imageTarget){if(!needle)throw Error('请先根据截图匹配额度中断的候选任务');scope='codex';feishuMatches=[];desktopMatches=desktopMatches.filter(x=>normalize(x.title)===needle);if(desktopMatches.length!==1)throw Error('截图对应的候选会话不唯一或不存在，未启动任务');}
 if(!needle&&hint.length>=2){const hasNamedCandidate=[...desktopMatches,...feishuMatches].some(x=>normalize(x.title).includes(hint));if(hasNamedCandidate)needle=hint;else throw Error('没有找到对应的任务，请说明任务名称');}
 if(needle){desktopMatches=desktopMatches.filter(x=>{const n=normalize(x.title);return n&&(n.includes(needle)||needle.includes(n));});feishuMatches=feishuMatches.filter(x=>normalize(x.title).includes(needle));if(desktopMatches.length>1||feishuMatches.length>1)throw Error('找到多个名称相近的任务，请再说清楚是哪一个');if(!desktopMatches.length&&!feishuMatches.length)throw Error('没有找到符合该名称、因额度暂停的任务');}
 if(notBefore&&desktopMatches.length!==1)throw Error('指定时间时请明确唯一的 Codex App 任务，未启动任务');
 if(notBefore&&Object.values(app.store.data.codexAppRetries||{}).some(j=>j.ownerId===context.senderId&&j.threadId===desktopMatches[0].threadId&&['running','needs_review'].includes(j.status)))throw Error('该任务正在运行或等待核对，无法保证按指定时间启动');
 const desktop=scope==='feishu'?{added:0,existing:0}:app.appQuotaQueue.enqueue(desktopMatches,{ownerId:context.senderId,chatId:context.scope.chat,requestId:context.sourceId,immediate:true,notBefore});
 const feishu=scope==='codex'?{restarted:0,pending:0,review:0}:app.bot.quotaQueue.restartSafe({messageIds:feishuMatches.map(x=>x.id),excludeMessageId:context.sourceId,immediate:true});
 if(desktop.added||desktop.ready||feishu.restarted||feishu.ready)kick(()=>void app.bot.quotaQueue.tick().catch(()=>{}));
 return {scope,scanned:found.scanned,notBefore:notBefore?new Date(notBefore).toISOString():null,codex:{...desktop,candidates:desktopMatches.map(x=>safeTitle(x.title))},feishu,intervalMinutes:30,maxHours:5,note:notBefore?'不会早于指定时间尝试；若仍因额度失败，每半小时重试，最多五小时。可能已有副作用的任务先核对；登记不代表完成。':'模型可用时先尝试继续；若仍因额度失败，每半小时重试，最多五小时。可能已有副作用的任务先核对；登记不代表完成。'};
}
export const recoverAllQuotaTasks=(context,deps)=>recoverQuotaTasks(context,deps,{scope:'both'});

// Read-only discovery helps resolve a screenshot or partial task name; it never enqueues a retry.
export async function listRecoveryCandidates(context,{apps,makeClient=createAppServerClient}={}){
 ownerApp(context,apps);const client=makeClient();let found;
 try{await client.initialize();found=await discoverQuotaFailedAppThreads(client);}finally{client.close();}
 return {scanned:found.scanned,candidates:found.matches.slice(0,50).map(x=>({title:safeTitle(x.title)})),note:'只读候选，未登记或启动；无法唯一确定时先向本人展示候选。'};
}

export function listRecoveryStatus(context,{apps}){
 const app=ownerApp(context,apps),jobs=Object.values(app.store.data.codexAppRetries||{}).filter(j=>j.ownerId===context.senderId&&j.chatId===context.scope.chat);

 const time=value=>Number.isSafeInteger(value)&&value>=0?value:null;
 const codex=jobs.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).slice(0,50).map(j=>({title:safeTitle(j.title),status:j.status,attempts:Number.isSafeInteger(j.attempts)?j.attempts:0,createdAt:time(j.createdAt),nextAt:j.status==='pending'?time(j.nextAt):null,lastAttemptAt:time(j.lastAttemptAt),lastAttemptKind:['busy','quota','retry','review','completed','superseded'].includes(j.lastAttemptKind)?j.lastAttemptKind:null,reason:j.status==='needs_review'?safeTitle(j.reason||'状态需要核对'):null}));
 const feishu={};for(const j of Object.values(app.store.data.quotaRetries||{})){if(j.event?.sender?.sender_id?.open_id!==context.senderId)continue;const status=String(j.status||'unknown');if(['pending','running','needs_review','interrupted','expired','exhausted','completed','failed','cancelled'].includes(status))feishu[status]=(feishu[status]||0)+1;}
 return {codex,feishu,omitted:Math.max(0,jobs.length-codex.length),note:'记录是续跑队列状态，不代表 Codex 原会话实时状态或任务已完成；旧记录可能没有原因。'};
}
export function listRecoveryReviews(context,{apps}){const app=ownerApp(context,apps);return {codex:app.appQuotaQueue.listReview(context.senderId,context.scope.chat).map(j=>({title:safeTitle(j.title),reason:safeTitle(j.reason)})),feishu:app.bot.quotaQueue.listAllReview(context.senderId)};}
export function approveRecoveryReviews(context,{apps},args={}){
 const app=ownerApp(context,apps),text=String(context.originalText||'').trim();
 if(!/(确认|同意|可以|继续|恢复|续跑|好|嗯|对)/.test(text)||deniesRecovery(text))throw Error('需要本人确认待核对的续跑任务');
 const all=/(全部|所有|都|一起|一并)/.test(text);const title=typeof args.title==='string'?args.title.trim():'';const scope=args.scope||'codex';if(!['codex','feishu','all'].includes(scope))throw Error('未知续跑范围');
 if(title&&!text.includes(title))throw Error('请明确说出要继续的任务名称');
 if(scope==='all'&&title)throw Error('确认全部时不能指定单个任务');
 if(scope==='all'&&!all&&app.appQuotaQueue.listReview(context.senderId,context.scope.chat).length+app.bot.quotaQueue.listAllReview(context.senderId).filter(x=>x.status==='needs_review').length>1)throw Error('有多项待核对任务，请明确是否全部继续');
 const codex=scope==='feishu'?{approved:0,unavailable:0}:app.appQuotaQueue.approveReviewed(context.senderId,context.scope.chat,context.sourceId,{title,all});
 const feishu=scope==='codex'?{approved:0,unavailable:0}:app.bot.quotaQueue.approveReviewed({all,ownerId:context.senderId});
 return {...codex,feishu,note:'已核对的任务将按每半小时重试；状态不确定的任务仍需逐项检查。'};
}
