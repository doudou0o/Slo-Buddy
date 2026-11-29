import {root} from '../config.mjs';
import path from 'node:path';
const GROUPS_RUNTIMES=path.join(root,'.private','group-workspaces');
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";

const MAX_CONTENT_CHARS = 12_000;

export function localDate(timestamp, timeZone = 'Asia/Shanghai') {
  const value = timestamp ? new Date(timestamp) : new Date();
  if (Number.isNaN(value.getTime())) {
    throw new Error("invalid message timestamp");
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(value);
}

export function buildRecord(event, ctx) {
  const rawContent = typeof event?.content === "string" ? event.content.trim() : "";
  const hasImage = event?.hasImage === true || event?.imageCount > 0 || event?.metadata?.hasImage === true
    || event?.media?.length > 0 || event?.originalMedia?.length > 0;
  if (!rawContent && !hasImage) return null;
  const content = rawContent
    ? (hasImage && !/\[image attached\]/iu.test(rawContent) ? `${rawContent} [image attached]` : rawContent)
    : hasImage ? "[image attached]" : "";

  const timestamp = event?.timestamp instanceof Date
    ? event.timestamp.toISOString()
    : typeof event?.timestamp === "number"
      ? new Date(event.timestamp).toISOString()
      : typeof event?.timestamp === "string"
        ? event.timestamp
        : new Date().toISOString();
  const senderId = ctx?.senderId ?? event?.senderId ?? event?.metadata?.senderId ?? "unknown";
  const messageId = ctx?.messageId ?? event?.messageId ?? event?.metadata?.messageId ?? createHash("sha256")
    .update(`${timestamp}\u0000${senderId}\u0000${content}`)
    .digest("hex");

  const record = {
    id: String(messageId),
    timestamp,
    senderId: String(senderId),
    senderName: typeof event?.senderName === "string" ? event.senderName : undefined,
    content: content.slice(0, MAX_CONTENT_CHARS),
    ...(hasImage ? { hasImage: true } : {}),
  };
  for (const field of ["speakerRole", "rootId", "parentId", "threadId"]) {
    const value = event?.[field] ?? ctx?.[field] ?? event?.metadata?.[field];
    if (typeof value === "string" && value.trim()) record[field] = value.trim();
    else if (typeof value === "number" && Number.isFinite(value)) record[field] = String(value);
  }
  return record;
}

export function readRecords(file, {strict=false} = {}) {
  if (!existsSync(file)) return [];
  const seen = new Set();
  const records = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (!record?.id || !record?.timestamp || !record?.content) {if(strict)throw new Error('group transcript record is incomplete');continue;}
      if(seen.has(record.id))continue;
      seen.add(record.id);
      records.push(record);
    } catch (error) {
      if(strict)throw new Error('group transcript contains invalid records', {cause:error});
      // Existing callers can still inspect later valid records.
    }
  }
  return records.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
}

function assertWorkspace(workspace, allowedRoot = GROUPS_RUNTIMES) {
  const base = realpathSync(allowedRoot), candidate = resolve(workspace);
  if (!candidate.startsWith(resolve(allowedRoot) + sep) || lstatSync(candidate).isSymbolicLink()) throw new Error("group transcript workspace must remain inside group workspaces");
  const real = realpathSync(candidate);
  if (!real.startsWith(base + sep)) throw new Error("group transcript workspace must remain inside group workspaces");
  return real;
}

export function resolveWorkspacePath(workspace, ...segments) {
  const base=realpathSync(workspace), target=resolve(base,...segments);
  if(!target.startsWith(base+sep))throw new Error("group path escapes workspace");
  let current=base;
  for(const part of target.slice(base.length+1).split(sep)){
    current=join(current,part);let stat;try{stat=lstatSync(current);}catch(error){if(error.code==='ENOENT')continue;throw error;}
    if(stat.isSymbolicLink()||(stat.isFile()&&stat.nlink!==1))throw new Error('group path escapes workspace or contains a link');
  }
  return target;
}

export function appendRecord({ workspace, record }, {allowedRoot,timeZone='Asia/Shanghai',strictConflict=false} = {}) {
  const safeWorkspace = assertWorkspace(workspace, allowedRoot);
  const date = localDate(record.timestamp,timeZone);
  const file = resolveWorkspacePath(safeWorkspace, "memory", "sessions", `${date}.ndjson`);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });

  if (existsSync(file)) {
    const existing = readFileSync(file, "utf8");
    for (const line of existing.split("\n")) {
      if (!line) continue;
      let previous;try {previous=JSON.parse(line);} catch {if(strictConflict)throw new Error('group transcript contains invalid records');continue;}
      if(previous.id!==record.id)continue;
      if(strictConflict&&['content','timestamp','threadId','rootId','parentId'].some(key=>(previous[key]||'')!==(record[key]||'')))throw new Error('group message changed since it was recorded; review required');
      return { appended: false, file, date };
    }
  }

  appendFileSync(file, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
  return { appended: true, file, date };
}

export function writeAtomically(file, content) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try{writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600,flag:'wx' });renameSync(temporary, file);}finally{try{unlinkSync(temporary)}catch(error){if(error.code!=='ENOENT')throw error}}
}
