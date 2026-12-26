import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { dailyFortune, localParts } from "./divination.mjs";
import { readBirthProfile, assertFortuneOwner } from "./divination-profile.mjs";

export function hasExceptionalVerdict(fortune) {
  const verdict = fortune?.notification;
  const direction =
    verdict?.level === "very_auspicious"
      ? "positive"
      : verdict?.level === "very_inauspicious"
        ? "caution"
        : null;
  return (
    fortune?.shouldNotify === true &&
    verdict?.status === "complete" &&
    direction !== null &&
    typeof verdict.reason === "string" &&
    verdict.reason.trim().length > 0 &&
    Array.isArray(fortune.strong) &&
    fortune.strong.length > 0 &&
    fortune.strong.every((s) => s.direction === direction) &&
    Array.isArray(fortune.evidence) &&
    fortune.evidence.length > 0
  );
}

export function fortuneCard(fortune, { preview = false, mentions = [] } = {}) {
  if (
    !Array.isArray(mentions) ||
    mentions.some(
      (id) => typeof id !== "string" || !/^ou_[a-zA-Z0-9]+$/.test(id),
    )
  )
    throw Error("卡片提及对象无效");
  const clip = (value, max) =>
    Array.from(String(value)).slice(0, max).join("") +
    (Array.from(String(value)).length > max ? "…" : "");
  const caution = fortune.strong.some((x) => x.direction === "caution");
  const tips = {
    财运: "适合整理报价、核对回款、复盘预算；别因为运势而冲动消费。",
    事业: "把重要想法说清楚，准备好材料，主动约一次关键沟通。",
    人缘与桃花: "可以自然地联系在意的人，给交流留点余地，不预设对方的态度。",
    谨慎行事: "今天多留一点缓冲：重要约定再核对一遍，情绪上来先停一停。",
  };
  const body = [
    `${fortune.date} · 流日 ${fortune.day}`,
    fortune.strong.length
      ? fortune.strong
          .map(
            (s) =>
              `**${s.category} · ${s.direction === "caution" ? "需特别留意" : "值得特别关注"}**\n${tips[s.category]}`,
          )
          .join("\n\n")
      : "今天未达到主动提醒条件，平常心安排就好。",
    fortune.assessment?.summary ? clip(fortune.assessment.summary, 180) : "",
    fortune.assessment?.actions?.length
      ? "**今天可以做**\n" +
        fortune.assessment.actions
          .slice(0, 2)
          .map((x) => "• " + clip(x, 120))
          .join("\n")
      : "",
    "**依据**\n" +
      fortune.evidence
        .slice(0, 4)
        .map((x) => "• " + clip(x, 180))
        .join("\n"),
    "🦥 顺时而动，事在人为。\n传统命理参考 · 事在人为。",
    mentions.map((id) => '<at id="' + id + '"></at>').join(" "),
    preview ? "🧪 手动测试预览；不代表自动触发，不计入正式群提醒次数。" : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    config: { wide_screen_mode: true },
    header: {
      template: caution ? "orange" : "green",
      title: {
        tag: "plain_text",
        content: (preview ? "【测试】" : "") + "Slo · 今日运势参考",
      },
    },
    elements: [{ tag: "div", text: { tag: "lark_md", content: body } }],
  };
}

export async function runFortuneReminder(
  job,
  {
    root,
    api,
    now = new Date(),
    profile = readBirthProfile(root),
    preview = false,
    evaluate = dailyFortune,
    authorized = () => true,
  },
) {
  assertFortuneOwner(profile, { app: job.app, user: job.ownerId, owner: true });
  if (job.mentions?.some((id) => id !== job.ownerId))
    throw Error("个人运势卡片只允许提及档案本人");
  if (preview) {
    if (!job.testChatId || job.testChatId === job.chatId)
      throw Error("需要独立的测试群");
    job = { ...job, chatId: job.testChatId };
  }
  const date = localParts(now).date;
  const fortune = await evaluate(profile, { date });
  if (!hasExceptionalVerdict(fortune))
    return {
      sent: false,
      date,
      assessmentStatus: fortune.notification?.status || "unassessed",
      reason:
        fortune.notification?.reason || "没有完整的大吉或大凶结论，保持静默",
    };
  if (!authorized()) throw Error("运势提醒目标授权已变化，未发送");
  // Render/validate before reserving: invalid local input must not consume today's delivery.
  const card = fortuneCard(fortune, { preview, mentions: job.mentions || [] });
  const dir = path.join(root, ".private", "divination");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = crypto
    .createHash("sha256")
    .update([job.app, job.chatId, date].join(":"))
    .digest("hex");
  const file = path.join(dir, key + ".json");
  let fd;
  try {
    fd = fs.openSync(file, "wx", 0o600);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    let previous = { status: "unknown" };
    try {
      previous = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {}
    return {
      sent: false,
      date,
      deliveryStatus: previous.status,
      message_id: previous.messageId,
      reason:
        "今日已有发送记录（" +
        previous.status +
        "），不重复发送；结果不明时需核查原消息",
    };
  }
  const record = {
    date,
    status: "reserved",
    at: now.toISOString(),
    methodVersion: fortune.methodVersion,
  };
  try {
    fs.writeFileSync(fd, JSON.stringify(record));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const save = () => {
    fs.writeFileSync(file + ".tmp", JSON.stringify(record), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
  };
  try {
    const sent = await api.request("/im/v1/messages?receive_id_type=chat_id", {
      method: "POST",
      body: {
        receive_id: job.chatId,
        msg_type: "interactive",
        content: JSON.stringify(card),
        uuid: crypto.randomUUID(),
      },
    });
    if (!sent.message_id) throw Error("发送未返回消息ID");
    record.messageId = sent.message_id;
    record.status = "sent";
    save();
    let verified = false;
    try {
      const got = await api.request(
        "/im/v1/messages/" + encodeURIComponent(sent.message_id),
      );
      verified =
        got.items?.some(
          (m) =>
            m.message_id === sent.message_id &&
            m.chat_id === job.chatId &&
            m.msg_type === "interactive" &&
            !m.deleted,
        ) === true;
    } catch {}
    record.status = verified ? "verified" : "unverified";
    save();
    return {
      sent: true,
      date,
      message_id: sent.message_id,
      verified,
      reason: verified
        ? "今日运势卡片已发送并读回确认"
        : "已获得发送回执，但未读回确认；不自动重发",
    };
  } catch (e) {
    record.status = "unknown";
    save();
    throw e;
  }
}
