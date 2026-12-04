import path from 'node:path';import crypto from 'node:crypto';
export function incomingScope(root,app,chat){if(typeof app!=='string'||!app||typeof chat!=='string'||!chat)throw Error('附件缺少应用或会话范围');const id=crypto.createHash('sha256').update(JSON.stringify([app,chat])).digest('hex').slice(0,24);return path.join(root,'artifacts/incoming',id);}
