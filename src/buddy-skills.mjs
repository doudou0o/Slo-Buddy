import fs from 'node:fs';import path from 'node:path';import {root} from './config.mjs';
export const skillCatalog=[{name:'meihua-divination',description:'梅花易数；用户说我们起一卦、卜一卦，按当下事情计算本互变卦并讨论处理建议。'},{name:'bazi-daily',description:'绑定本人的八字综合日运参考，结合本命、大运、年月至流日，给当天重点；普通日不打扰。'},{name:'desktop-codex',description:'所有者委托桌面Codex操作本人电脑上的应用和浏览器，如查看提醒事项、美团加购；投递任务并查询结果或接手请求。'},{name:'group-ledger',description:'在本群飞书账本记录金钱、物品或人情往来，查询余额、核账、部分结清或更正。'},{name:'reminders',description:'聊天管理一次性提醒；已配对所有者还可创建、查询、暂停、恢复或取消当前会话的通用定时执行任务。'},{name:'group-image-archive',description:'按真人明确要求，从当前群或话题定位指定图片，结合上下文命名并保存到本群共享云盘。'},{name:'meituan-takeaway',description:'复用Codex外卖Skill，按地址和餐品需求通过美团H5选餐加购；止于购物车，不结算不付款。'},{name:'weather',description:'查询城市当前天气与未来几天预报，调用get_weather，不凭记忆预测天气。'},{name:'workspace-files',description:'查找允许工作目录内的文件并读取文本；调用list_local_files/search_local_files/read_local_file。'},{name:'feishu-documents',description:'创建、读取和追加获准飞书文档，遵守当前会话资源白名单。'}];
export function readSkill(name) {
  if (!skillCatalog.some(skill => skill.name === name)) throw Error('未安装此Skill');
  return fs.readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8');
}
