#!/usr/bin/env node
import {root} from '../src/config.mjs';
import path from 'node:path';
const GROUPS_RUNTIMES=path.join(root,'.private','group-workspaces');
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readRecords, writeAtomically, resolveWorkspacePath } from "../src/group-router/transcript-collector.js";

export { readRecords };

const ROOT = GROUPS_RUNTIMES;
const MAX_MESSAGE_CHARS = 360;
const MAX_TOPIC_SECTIONS = 10;
const MAX_CANDIDATES = 5;
const FOLLOW_UP = /(?:待办|todo|明天|下周|提醒|记得|计划|决定|确认|约|一起|需要)/iu;
const SUMMARY_STOP_WORDS = new Set([
  "的", "了", "和", "是", "在", "我", "你", "他", "她", "它", "这", "那", "有", "就", "都", "也", "还", "吗", "呢", "啊", "呀", "吧", "哦", "嗯", "一个", "一下", "什么", "怎么", "然后", "今天", "昨天", "现在", "消息", "群聊", "可以", "我们", "他们", "自己", "这个", "那个", "进行", "讨论", "关于", "就是", "不是", "还是", "因为", "所以", "觉得", "感觉", "如果", "但是", "可能", "真的", "没有", "已经", "看看", "哈哈", "好的", "嗯嗯",
  "the", "a", "an", "and", "or", "is", "are", "was", "were", "to", "of", "in", "on", "for", "with", "it", "this", "that", "you", "i", "we",
]);

function args(argv) {
  const result = { slug: null, date: null, dryRun: false, force: false, timeZone: 'Asia/Shanghai' };
  for (let index = 2; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--group") result.slug = argv[++index];
    else if (value === "--date") result.date = argv[++index];
    else if (value === "--timezone") result.timeZone = argv[++index];
    else if (value === "--dry-run") result.dryRun = true;
    else if (value === "--force") result.force = true;
    else throw new Error(`unknown argument: ${value}`);
  }
  if (!result.slug) throw new Error("--group is required");
  if (!/^[a-z0-9-]+$/u.test(result.slug)) throw new Error("invalid group slug");
  if (result.date && !/^\d{4}-\d{2}-\d{2}$/u.test(result.date)) throw new Error("date must be YYYY-MM-DD");
  return result;
}

function today(timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function workspaceFor(slug, root = ROOT) {
  const base = resolve(root);
  const workspace = resolve(base, slug);
  if (!workspace.startsWith(`${base}/`)) throw new Error("group workspace escapes runtime root");
  if (lstatSync(workspace).isSymbolicLink()) throw new Error("group workspace cannot be a symlink");
  const real = realpathSync(workspace), realBase = realpathSync(base);
  if (!real.startsWith(`${realBase}/`)) throw new Error("group workspace escapes runtime root");
  return real;
}

function displayName(record) {
  return record.senderName || record.senderId || "群成员";
}

function localTime(timestamp, timeZone = 'Asia/Shanghai') {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(timestamp));
}

function short(text) {
  const normalized = String(text).replace(/\s+/gu, " ").trim();
  return normalized.length > MAX_MESSAGE_CHARS ? `${normalized.slice(0, MAX_MESSAGE_CHARS - 1)}…` : normalized;
}

function topicTerms(text) {
  const normalized = String(text ?? "").toLowerCase();
  const segments = typeof Intl.Segmenter === "function"
    ? [...new Intl.Segmenter("zh", { granularity: "word" }).segment(normalized)].filter((item) => item.isWordLike).map((item) => item.segment)
    : normalized.match(/[\p{Script=Han}]{2,}|[a-z0-9][a-z0-9_-]+/giu) ?? [];
  return segments.map((term) => term.trim())
    .filter((term) => term.length > 1 && !SUMMARY_STOP_WORDS.has(term) && !/^\d+$/u.test(term));
}

function overlapScore(left, right) {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const term of left) if (right.has(term)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

function mergeTopic(target, record, terms) {
  target.records.push(record);
  target.speakers.add(displayName(record));
  for (const term of terms) target.termCounts.set(term, (target.termCounts.get(term) ?? 0) + 1);
}

function topicTitle(topic) {
  return [...topic.termCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh"))
    .slice(0, 3)
    .map(([term]) => term)
    .join(" · ") || "群聊交流";
}

function representativeMessages(topic) {
  const terms = new Set(topic.termCounts.keys());
  return topic.records.map((record, index) => {
    const text = String(record.content ?? "").replace(/\s+/gu, " ").trim();
    const matches = topicTerms(text).filter((term) => terms.has(term)).length;
    return { record, index, text, score: matches * 100 + Math.min(text.length, 100) };
  }).filter((item) => item.text.length > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 2)
    .sort((a, b) => a.index - b.index)
    .map(({ record, text }) => `「${displayName(record)}：${short(text)}」`);
}

export function buildTopicDigest(records, { maxTopics = MAX_TOPIC_SECTIONS } = {}) {
  const topics = [];
  for (const record of records) {
    const terms = topicTerms(record.content);
    const termSet = new Set(terms);
    let best;
    let bestScore = 0;
    if (termSet.size > 0) {
      for (const topic of topics) {
        const score = overlapScore(termSet, new Set(topic.termCounts.keys()));
        if (score > bestScore) {
          best = topic;
          bestScore = score;
        }
      }
    }
    if (!best && termSet.size === 0 && topics.length > 0) best = topics.at(-1);
    if (!best || (termSet.size > 0 && bestScore < 0.12)) {
      best = { records: [], speakers: new Set(), termCounts: new Map() };
      topics.push(best);
    }
    mergeTopic(best, record, terms);
  }

  if (topics.length > maxTopics) {
    const ranked = [...topics].sort((a, b) => b.records.length - a.records.length);
    const retained = ranked.slice(0, Math.max(0, maxTopics - 1));
    const remainder = ranked.slice(Math.max(0, maxTopics - 1));
    const other = { records: [], speakers: new Set(), termCounts: new Map() };
    for (const topic of remainder) for (const record of topic.records) mergeTopic(other, record, topicTerms(record.content));
    topics.splice(0, topics.length, ...retained, other);
  }

  return topics
    .sort((a, b) => String(a.records[0]?.timestamp).localeCompare(String(b.records[0]?.timestamp)))
    .map((topic) => {
      const title = topicTitle(topic);
      const people = [...topic.speakers].join("、") || "群成员";
      const examples = representativeMessages(topic);
      const focus = [...topic.termCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh"))
        .slice(0, 6)
        .map(([term]) => term)
        .join("、");
      return {
        title,
        count: topic.records.length,
        speakers: [...topic.speakers],
        firstTimestamp: topic.records[0]?.timestamp,
        summary: `围绕${focus ? `「${focus}」` : "日常交流"}展开，共 ${topic.records.length} 条消息，参与者：${people}。${examples.length ? `代表内容：${examples.join("；")}` : ""}`,
      };
    });
}

export function renderDaily({ slug, date, records, codexSummary = [] }) {
  const speakers = [...new Set(records.map(displayName))];
  const topics = buildTopicDigest(records);
  const topicRecordCount = topics.reduce((sum, topic) => sum + topic.count, 0);

  return [
    `# ${date} · ${slug} 群聊日记`,
    "",
    "> 自动整理；仅来自本群当天已持久采集的普通消息。它不是私聊记忆，也不会自动更新群 `MEMORY.md`。",
    "",
    ...(codexSummary.length ? ["## Codex 摘要（仅来自本群记录）", ...codexSummary.map(item => `- ${item.text}（来源：${item.sourceIds.join("、")}）`), ""] : []),
    "## 活动概览",
    `- ${records.length} 条消息，${speakers.length} 位参与者：${speakers.join("、")}。`,
    `- 原始来源：\`memory/sessions/${date}.ndjson\`。`,
    "",
    `## 话题总结（基于当天全部 ${records.length} 条消息）`,
    ...topics.map((topic) => `- **${topic.title}**（${topic.count} 条，${topic.speakers.join("、") || "群成员"}）：${topic.summary}`),
    `- 覆盖校验：${topicRecordCount}/${records.length} 条原始消息已纳入话题归类；逐条原文仍保存在 NDJSON，不复制进日记。`,
    ""
  ].join("\n");
}

export function renderCandidates({ slug, date, records, timeZone='Asia/Shanghai' }) {
  const candidates = records.filter((record) => FOLLOW_UP.test(record.content)).slice(-MAX_CANDIDATES);
  if (candidates.length === 0) return null;
  return [
    `# ${date} · ${slug} 候选记忆`,
    "",
    "> 自动标出的协作/待跟进信号，尚未确认，不能直接写入 `MEMORY.md`。",
    "",
    ...candidates.map((record) => `- [ ] ${localTime(record.timestamp,timeZone)} · **${displayName(record)}**：${short(record.content)}`),
    ""
  ].join("\n");
}

export function digestRecords(records) {
  return createHash("sha256").update(JSON.stringify(records)).digest("hex");
}

function digestText(text) {
  return createHash("sha256").update(text).digest("hex");
}

function readState(file) {
  if (!existsSync(file)) return null;
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export function curate({ slug, date, dryRun = false, force = false, codexSummary = null, requireCodex = false, expectedSourceDigest = null, workspaceRoot = ROOT, timeZone='Asia/Shanghai' }) {
  const workspace = workspaceFor(slug, workspaceRoot);
  const source = resolveWorkspacePath(workspace, "memory", "sessions", `${date}.ndjson`);
  const daily = resolveWorkspacePath(workspace, "memory", "daily", `${date}.md`);
  const candidates = resolveWorkspacePath(workspace, "memory", "candidates", `${date}.md`);
  const stateFile = resolveWorkspacePath(workspace, "memory", "daily", `${date}.curator.json`);
  const records = readRecords(source,{strict:true});

  if (records.length === 0) return { status: "no-signal", slug, date, source };
  const sourceDigest = digestRecords(records);
  if (expectedSourceDigest !== null && expectedSourceDigest !== sourceDigest) throw new Error("群记录在摘要生成期间发生变化，未写入旧摘要");
  const state = readState(stateFile);
  if (existsSync(daily) && !force) {
    const currentDaily = readFileSync(daily, "utf8");
    if (!state || state.dailyDigest !== digestText(currentDaily)) {
      return { status: "protected-existing", slug, date, source, daily };
    }
    if (state.sourceDigest === sourceDigest && (!requireCodex || state.codexVersion === 1)) return { status: "unchanged", slug, date, source, daily, records: records.length };
  }

  const dailyContent = renderDaily({ slug, date, records, codexSummary: codexSummary || [] });
  const candidateContent = renderCandidates({ slug, date, records, timeZone });
  const candidateExists = existsSync(candidates);
  const currentCandidates = candidateExists ? readFileSync(candidates, "utf8") : null;
  const candidateModified = candidateExists && (!state?.candidateManaged || state.candidateDigest !== digestText(currentCandidates));
  if (!dryRun) {
    writeAtomically(daily, dailyContent);
    if (candidateContent && (!candidateModified || force)) writeAtomically(candidates, candidateContent);
    const finalCandidates = candidateContent && (!candidateModified || force) ? candidateContent : currentCandidates;
    writeAtomically(stateFile, JSON.stringify({
      sourceDigest,
      ...(codexSummary !== null ? {codexVersion: 1} : {}),
      dailyDigest: digestText(dailyContent),
      candidateDigest: finalCandidates === null ? null : digestText(finalCandidates),
      candidateManaged: candidateContent ? !candidateModified || force : state?.candidateManaged === true && finalCandidates === currentCandidates,
      updatedAt: new Date().toISOString(),
    }, null, 2) + "\n");
  }
  return {
    status: dryRun ? "dry-run" : "curated",
    slug,
    date,
    source,
    daily,
    candidates: candidateContent ? candidates : null,
    candidateStatus: candidateModified && !force ? "protected-existing" : candidateContent ? "written" : "none",
    records: records.length,
    topics: buildTopicDigest(records).length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = args(process.argv);
    console.log(JSON.stringify(curate({ ...options, date: options.date ?? today(options.timeZone) })));
  } catch (error) {
    console.error(`[everbuddy-group-daily-curator] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
