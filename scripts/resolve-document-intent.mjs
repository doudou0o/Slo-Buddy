import {documentCreateIntent} from '../src/document-create-intent.mjs';import {root} from '../src/config.mjs';
// Operator must independently inspect the target folder and confirm absence.
const [app,chat,confirmation,...extra]=process.argv.slice(2);
if(!app||!/^[a-zA-Z0-9_-]+$/.test(app)||!chat||confirmation!=='--confirm-not-created'||extra.length)throw Error('用法：resolve-document-intent.mjs <应用 ID> <会话或会话:话题 ID> --confirm-not-created；仅在人工核实确未创建后使用');
documentCreateIntent(root,app,chat).clearConfirmedAbsent();console.log('已清除无文档 ID 的待核对记录');
