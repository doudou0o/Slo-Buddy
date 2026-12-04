import {CronExpressionParser} from 'cron-parser';import {validTimeZone} from './time-zone.mjs';
function localDay(ms,tz){return new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));}
function startOfDay(ms,tz){const day=localDay(ms,tz);let lo=Math.floor(ms/1000)-28*3600,hi=Math.floor(ms/1000);while(lo+1<hi){const mid=Math.floor((lo+hi)/2);if(localDay(mid*1000,tz)===day)hi=mid;else lo=mid;}return hi*1000;}
export function requestedRecoveryTime(text,{now=Date.now(),timezone='Asia/Shanghai'}={}){
 if(!validTimeZone(timezone))throw Error('续跑时区无效');const value=String(text||'');
 if(/下周|下星期|\d{1,2}月\d{1,2}|\d{4}-\d{1,2}-\d{1,2}|(?:\d+|[一二两三四五六七八九十半]+)\s*(?:个)?\s*(?:分钟|小时|天)\s*(?:后|以后)/.test(value))throw Error('尚不能可靠识别这个续跑时间，未启动任务');
 const match=value.match(/(?:(凌晨|早上|上午|中午|下午|傍晚|晚上|今晚)\s*)?(\d{1,2})(?:[:：](\d{1,2})|点(?:(\d{1,2})分?|半)?)/);
 if(!match){if(/明天|后天|今晚|明早|稍后|晚点|以后再/.test(value))throw Error('请明确续跑时间，未启动任务');return 0;}
 let hour=Number(match[2]),minute=match[0].includes('半')?30:Number(match[3]||match[4]||0);if(hour>23||minute>59)throw Error('续跑时间无效');if(/下午|傍晚|晚上|今晚/.test(match[1]||'')&&hour<12)hour+=12;if(match[1]==='凌晨'&&hour===12)hour=0;
 const iterator=CronExpressionParser.parse(`${minute} ${hour} * * *`,{tz:timezone,currentDate:new Date(startOfDay(now,timezone)-1000)});let date=iterator.next();for(let n=/后天/.test(value)?2:/明天/.test(value)?1:0;n>0;n--)date=iterator.next();const timestamp=date.getTime();if(timestamp<=now)throw Error('指定的续跑时间已过去，请重新指定');return timestamp;
}
