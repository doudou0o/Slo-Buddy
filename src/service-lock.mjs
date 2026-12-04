import fs from 'node:fs';

// Exclusive creation prevents two processes from both starting on one data root.
// Never reclaim an existing lock automatically: a check-then-unlink stale-lock
// cleanup can delete a lock just acquired by a concurrent starter.
export function acquireServiceLock(file,{pid=process.pid}={}){
 let fd;
 try{fd=fs.openSync(file,'wx',0o600)}catch(error){if(error.code==='EEXIST')throw Error('服务锁已存在：请先确认没有服务运行；异常退出遗留锁须在核实后手动清理');throw error;}
 try{fs.writeFileSync(fd,String(pid));fs.fsyncSync(fd);const identity=fs.fstatSync(fd);return ()=>{try{const current=fs.lstatSync(file);if(current.dev===identity.dev&&current.ino===identity.ino&&fs.readFileSync(file,'utf8')===String(pid))fs.unlinkSync(file)}catch{}};}finally{fs.closeSync(fd)}
}
