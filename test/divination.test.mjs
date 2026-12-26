import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  birthChart,
  meihua,
  dailyFortune,
  localParts,
} from "../src/divination.mjs";
import {
  runFortuneReminder as runRealReminder,
  fortuneCard,
  hasExceptionalVerdict,
} from "../src/fortune-reminder.mjs";
// Transport-only fixture: not a real astrological judgement. The production
// entry always uses dailyFortune; no MCP or schedule argument can supply this.
function syntheticExceptionalEvaluator(p, { date }) {
  const f = dailyFortune(p, { date });
  return date === "2026-12-01"
    ? f
    : {
        ...f,
        shouldNotify: true,
        strong: [{ category: "事业", direction: "positive" }],
        notification: {
          status: "complete",
          level: "very_auspicious",
          reason: "仅供发送流程测试的合成结论",
        },
      };
}
function runSyntheticReminder(job, options) {
  return runRealReminder(job, {
    evaluate: syntheticExceptionalEvaluator,
    ...options,
  });
}
// Public library fixture, not a personal profile.
const profile = {
  calendar: "solar",
  year: 2005,
  month: 12,
  day: 23,
  hour: 8,
  minute: 37,
  timezone: "Asia/Shanghai",
  owner: { app: "demo", user: "demo-owner" },
};
test("published EightChar fixture and lunar roundtrip", () => {
  const c = birthChart(profile);
  assert.deepEqual(c.pillars, ["乙酉", "戊子", "辛巳", "壬辰"]);
  const l = c.lunar;
  assert.deepEqual(
    birthChart({
      ...profile,
      calendar: "lunar",
      year: l.year,
      month: Math.abs(l.month),
      day: l.day,
      leap: l.month < 0,
    }).pillars,
    c.pillars,
  );
});
test("Gregorian year and lunar year are not mistaken for BaZi year at Lichun", () => {
  const a = birthChart({ ...profile, year: 2024, month: 2, day: 3 }),
    b = birthChart({ ...profile, year: 2024, month: 2, day: 5 });
  assert.equal(a.pillars[0], "癸卯");
  assert.equal(b.pillars[0], "甲辰");
  assert.equal(b.lunar.year, 2023);
});
test("all 64 hexagrams and six moving lines retain correct bits", () => {
  const all = new Set();
  for (let u = 1; u <= 8; u++)
    for (let l = 1; l <= 8; l++)
      for (let n = 1; n <= 6; n++) {
        const r = meihua({
          numbers: [u, l, n],
          at: "2026-12-07T00:00:00+08:00",
        });
        all.add(r.original.name);
        assert.equal(r.original.bits ^ r.changed.bits, 1 << (n - 1));
        assert.equal(r.movingLine, n);
        assert.equal(
          r.body.trigram,
          n <= 3 ? r.original.upper : r.original.lower,
        );
      }
  assert.equal(all.size, 64);
});
test("known three-number cast and zero remainder", () => {
  const r = meihua({ numbers: [1, 8, 1] });
  assert.equal(r.original.name, "否");
  assert.equal(r.mutual.name, "渐");
  assert.equal(r.changed.name, "无妄");
  assert.equal(r.relation, "用生体");
  const z = meihua({ numbers: [8, 8, 6] });
  assert.equal(z.original.name, "坤");
  assert.equal(z.movingLine, 6);
  assert.throws(() => meihua({ numbers: [0, 1, 2] }));
});
test("Beijing midnight and independent time cast reproduce", () => {
  const at = "2026-12-06T16:01:00Z";
  assert.equal(localParts(at).date, "2026-12-07");
  assert.deepEqual(meihua({ at }), meihua({ at }));
});
test("invalid calendar/time/date rejected", () => {
  assert.throws(() => birthChart({ ...profile, hour: 24 }));
  assert.throws(() => birthChart({ ...profile, timezone: "UTC" }));
  assert.throws(() => dailyFortune(profile, { date: "2026-02-30" }));
  assert.throws(() => dailyFortune(profile, { date: "bad" }));
});
test("rob-wealth is not treated as wealth, and scores have evidence", () => {
  for (let i = 0; i < 60; i++) {
    const date = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10),
      f = dailyFortune(profile, { date });
    if (f.tenGod === "劫财")
      assert.equal(
        f.signals.find((x) => x.category === "财运").evidenceCount,
        0,
      );
    assert.equal(f.shouldNotify, f.strong.length > 0);
    assert.ok(!JSON.stringify(f).includes("2005"));
  }
});
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fortune-test-"));
  const job = { app: "demo", chatId: "demo-group", ownerId: "demo-owner" };
  let calls = 0;
  const api = {
    request: async (route) => {
      calls++;
      return route.includes("?")
        ? { message_id: "demo-message" }
        : {
            items: [
              {
                message_id: "demo-message",
                chat_id: "demo-group",
                msg_type: "interactive",
              },
            ],
          };
    },
  };
  const strongDate = "2026-12-02",
    quietDate = "2026-12-01";
  return {
    root,
    job,
    api,
    now: new Date(strongDate + "T07:00:00+08:00"),
    quiet: new Date(quietDate + "T07:00:00+08:00"),
    calls: () => calls,
  };
}
test("transport fixture: quiet verdict sends nothing; synthetic exceptional verdict sends once", async () => {
  const x = fixture();
  try {
    const opts = { root: x.root, api: x.api, profile };
    assert.equal(
      (await runSyntheticReminder(x.job, { ...opts, now: x.quiet })).sent,
      false,
    );
    assert.equal(x.calls(), 0);
    const r = await runSyntheticReminder(x.job, { ...opts, now: x.now });
    assert.equal(r.verified, true);
    assert.equal(x.calls(), 2);
    assert.equal(
      (await runSyntheticReminder(x.job, { ...opts, now: x.now })).sent,
      false,
    );
    assert.equal(x.calls(), 2);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("uncertain send never automatically retries", async () => {
  const x = fixture();
  try {
    let calls = 0;
    const opts = {
      root: x.root,
      profile,
      now: x.now,
      api: {
        request: async () => {
          calls++;
          throw Error("timeout");
        },
      },
    };
    await assert.rejects(runSyntheticReminder(x.job, opts));
    const r = await runSyntheticReminder(x.job, opts);
    assert.equal(r.sent, false);
    assert.equal(calls, 1);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("cards contain neither birth profile nor threats or prediction probabilities", () => {
  const f = dailyFortune(profile, { date: "2026-12-07" }),
    c = JSON.stringify(fortuneCard(f));
  assert.ok(c.includes("传统命理参考"));
  assert.ok(!c.includes("2005"));
  assert.ok(!c.includes("必有灾"));
});

import lunar from "lunar-javascript";
import { tenGod } from "../src/divination.mjs";
import {
  fortuneForOwner,
  assertFortuneOwner,
} from "../src/divination-profile.mjs";
import { spawnSync } from "node:child_process";
test("all 100 ten-god combinations match library lookup", () => {
  for (const a of "甲乙丙丁戊己庚辛壬癸")
    for (const b of "甲乙丙丁戊己庚辛壬癸")
      assert.equal(tenGod(a, b), lunar.LunarUtil.SHI_SHEN[a + b]);
  assert.throws(() => tenGod("", "甲"));
  assert.throws(() => tenGod("甲乙", "甲"));
});
test("explicit cast time must include zone and be a real date", () => {
  for (const at of [
    "2026-12-07",
    "2026-12-07T01:00:00",
    "2026-02-30T01:00:00+08:00",
    "2026-01-01T24:00:00+08:00",
    null,
    0,
  ])
    assert.throws(() => meihua({ at }));
  assert.equal(meihua({ at: "2026-12-06T16:01:00Z" }).local.hour, 0);
});
test("lunar leap month and input conventions cannot silently disagree", () => {
  assert.throws(() => birthChart({ ...profile, calendar: "lunar", month: -2 }));
  assert.throws(() => birthChart({ ...profile, leap: true }));
  assert.throws(() =>
    birthChart({ ...profile, calendar: "lunar", leap: "true" }),
  );
  const c = birthChart({ ...profile, year: 2023, month: 3, day: 22 });
  assert.equal(c.lunar.month, -2);
  assert.equal(c.lunar.day, 1);
  assert.equal(
    birthChart({
      ...profile,
      calendar: "lunar",
      year: 2023,
      month: 2,
      day: 1,
      leap: true,
    }).solar,
    c.solar,
  );
});
test("bound owner identity is enforced across apps, people and ownership flags", () => {
  assert.doesNotThrow(() =>
    assertFortuneOwner(profile, {
      app: "demo",
      user: "demo-owner",
      owner: true,
    }),
  );
  for (const identity of [
    { app: "other", user: "demo-owner", owner: true },
    { app: "demo", user: "other", owner: true },
    { app: "demo", user: "demo-owner", owner: false },
  ])
    assert.throws(() => assertFortuneOwner(profile, identity));
});
test("owner tools return daily material without returning private profile", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fortune-profile-"));
  try {
    fs.mkdirSync(path.join(root, ".private", "divination"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(root, ".private", "divination", "profile.json"),
      JSON.stringify({ ...profile, place: "private-city" }),
    );
    assert.throws(() =>
      fortuneForOwner(root, { app: "demo", user: "intruder", owner: true }, {}),
    );
    const f = fortuneForOwner(
      root,
      { app: "demo", user: "demo-owner", owner: true },
      { date: "2026-12-07" },
    );
    assert.ok(!JSON.stringify(f).includes("private-city"));
    assert.equal(f.date, "2026-12-07");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("reminder rejects wrong profile binding and prevents test-to-production fallback", async () => {
  const x = fixture();
  try {
    await assert.rejects(
      runSyntheticReminder(
        { ...x.job, ownerId: "other" },
        { root: x.root, api: x.api, profile, now: x.now },
      ),
    );
    await assert.rejects(
      runSyntheticReminder(x.job, {
        root: x.root,
        api: x.api,
        profile,
        now: x.now,
        preview: true,
      }),
    );
    await assert.rejects(
      runSyntheticReminder(
        { ...x.job, testChatId: x.job.chatId },
        { root: x.root, api: x.api, profile, now: x.now, preview: true },
      ),
    );
    assert.equal(x.calls(), 0);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("simultaneous runners send once", async () => {
  const x = fixture();
  try {
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        runSyntheticReminder(x.job, {
          root: x.root,
          api: x.api,
          profile,
          now: x.now,
        }),
      ),
    );
    assert.equal(results.filter((r) => r.sent).length, 1);
    assert.equal(x.calls(), 2);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("readback mismatch remains unverified and does not retry", async () => {
  const x = fixture();
  try {
    let sends = 0;
    const api = {
      request: async (route) =>
        route.includes("?")
          ? (sends++, { message_id: "m" })
          : {
              items: [
                {
                  message_id: "m",
                  chat_id: "other-group",
                  msg_type: "interactive",
                },
              ],
            },
    };
    const opts = { root: x.root, api, profile, now: x.now };
    assert.equal((await runSyntheticReminder(x.job, opts)).verified, false);
    const r = await runSyntheticReminder(x.job, opts);
    assert.equal(r.deliveryStatus, "unverified");
    assert.equal(sends, 1);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("test preview uses independent chat and does not consume formal quota", async () => {
  const x = fixture();
  try {
    const targets = [],
      api = {
        request: async (route, opts) => {
          if (route.includes("?")) {
            targets.push(opts.body.receive_id);
            return { message_id: "m" };
          }
          return { items: [] };
        },
      },
      job = { ...x.job, testChatId: "independent-test" },
      opts = { root: x.root, api, profile, now: x.now };
    assert.equal(
      (await runSyntheticReminder(job, { ...opts, preview: true })).sent,
      true,
    );
    assert.equal((await runSyntheticReminder(job, opts)).sent, true);
    assert.deepEqual(targets, ["independent-test", "demo-group"]);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("CLI rejects silent argument mistakes", () => {
  for (const [script, args] of [
    ["meihua-divination/scripts/cast.mjs", ["[]"]],
    ["meihua-divination/scripts/cast.mjs", ['{"unexpected":1}']],
    ["bazi-daily/scripts/daily.mjs", ["--date"]],
    ["bazi-daily/scripts/daily.mjs", ["--chart", "--date", "2026-12-07"]],
  ]) {
    const r = spawnSync(
      process.execPath,
      [new URL("../skills/" + script, import.meta.url).pathname, ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 1);
    assert.ok(r.stderr.trim());
    assert.equal(r.stdout, "");
  }
});
test("corrupt profile never echoes birth data into tool errors", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fortune-corrupt-"));
  try {
    fs.mkdirSync(path.join(root, ".private", "divination"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(root, ".private", "divination", "profile.json"),
      '{"private_birth_secret":',
    );
    assert.throws(
      () =>
        fortuneForOwner(
          root,
          { app: "demo", user: "demo-owner", owner: true },
          {},
        ),
      (e) =>
        !e.message.includes("private_birth_secret") &&
        e.message.includes("校验失败"),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ordinary clashes and day-master control are never promoted to extreme fortune", async () => {
  const f = dailyFortune(profile, { date: "2027-01-08" });
  assert.equal(f.day, "丁亥");
  const caution = f.signals.find((s) => s.category === "谨慎行事");
  assert.deepEqual(caution.evidenceIds, [
    "branch-clash",
    "stem-controls-master",
  ]);
  assert.equal(caution.evidenceCount, 2);
  assert.equal(f.shouldNotify, false);
  assert.deepEqual(f.strong, []);
  const x = fixture();
  try {
    const r = await runRealReminder(x.job, {
      root: x.root,
      api: x.api,
      profile,
      now: new Date("2027-01-08T07:00:00+08:00"),
    });
    assert.equal(r.sent, false);
    assert.equal(r.assessmentStatus, "insufficient_context");
    assert.equal(x.calls(), 0);
    assert.equal(
      fs.existsSync(path.join(x.root, ".private", "divination")),
      false,
    );
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test("a year of simplified flow-day observations cannot authorize automatic alerts", () => {
  for (let i = 0; i < 365; i++) {
    const date = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10),
      f = dailyFortune(profile, { date });
    assert.equal(f.shouldNotify, false);
    assert.equal(hasExceptionalVerdict(f), false);
    assert.equal(f.notification.level, "unassessed");
  }
});
test("sender rejects old score-only, ordinary, incomplete, and contradictory verdicts", async () => {
  const base = syntheticExceptionalEvaluator(profile, { date: "2026-12-02" });
  const variants = [
    { ...base, notification: undefined },
    { ...base, notification: { ...base.notification, level: "ordinary" } },
    {
      ...base,
      notification: { ...base.notification, status: "insufficient_context" },
    },
    { ...base, notification: { ...base.notification, reason: "" } },
    { ...base, strong: [{ category: "谨慎行事", direction: "caution" }] },
  ];
  for (const f of variants) {
    const x = fixture();
    try {
      const r = await runRealReminder(x.job, {
        root: x.root,
        api: x.api,
        profile,
        now: x.now,
        evaluate: () => f,
      });
      assert.equal(r.sent, false);
      assert.equal(x.calls(), 0);
    } finally {
      fs.rmSync(x.root, { recursive: true, force: true });
    }
  }
});
test("authorization revoked while a model is evaluating blocks delivery", async () => {
  const x = fixture();
  try {
    const r = runSyntheticReminder(x.job, {
      root: x.root,
      api: x.api,
      profile,
      now: x.now,
      authorized: () => false,
    });
    await assert.rejects(r, /授权已变化/);
    assert.equal(x.calls(), 0);
  } finally {
    fs.rmSync(x.root, { recursive: true, force: true });
  }
});
test('daily card stays brief even when the assessment is verbose',()=>{const f=dailyFortune(profile,{date:'2026-12-07'});f.assessment={summary:'参考'.repeat(800),actions:Array(16).fill('行动'.repeat(800))};f.evidence=Array(16).fill('依据'.repeat(800));const c=fortuneCard(f);assert.ok(c.elements[0].text.content.length<1500);});
