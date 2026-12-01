import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Read and hash only a regular, unlinked image inside the configured staging root.
export function inspectReviewImage(root, file) {
 const base=fs.realpathSync(root),requested=path.resolve(file),real=fs.realpathSync(requested);
 if(real!==requested||!real.startsWith(base+path.sep)||!/\.(?:png|jpe?g|webp)$/i.test(real))throw Error('审核图片不在生成目录');
 const fd=fs.openSync(real,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const before=fs.fstatSync(fd);if(!before.isFile()||before.nlink!==1||before.size<1||before.size>20*1024*1024)throw Error('审核图片无效或过大');const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd);if(bytes.length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('审核图片已变化');return {file:real,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};}finally{fs.closeSync(fd)}
}
