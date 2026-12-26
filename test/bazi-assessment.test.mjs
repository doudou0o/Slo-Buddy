import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { assessBazi } from "../src/bazi-assessment.mjs";
const profile = {
  calendar: "solar",
  year: 2005,
  month: 12,
  day: 23,
  hour: 8,
  minute: 37,
  timezone: "Asia/Shanghai",
  chartSex: "male",
  owner: { app: "example", user: "owner" },
  place: "private-example-city",
};
const natal = {
  strength: "weak",
  overview: "测试用本命解释",
  favorable: ["土"],
  unfavorable: ["木"],
  basis: "月令根气透干一起看，保留解释条件。",
  evidenceIds: ["natal.month", "natal.roots", "natal.pillar.1"],
  disputes: [],
};
const report = {
  level: "ordinary",
  category: "事业",
  summary: "今天正常推进手头事情。",
  natalBasis: "根据本命结构作参考。",
  baselineDisputesResolution: "测试基线没有关键分歧。",
  timeContext: "时运背景只是一部分。",
  dayTrigger: "当日变化不足以单独通知。",
  whyToday: "今天没有特别值得打扰的增量。",
  counterEvidence: "不把单个合冲当成必然变化。",
  disputes: [],
  actions: ["核对要完成的事情。"],
  evidenceIds: ["natal.month", "luck.current", "day"],
};
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bazi-assess-"));
  const dir = path.join(root, "skills/bazi-daily/references");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(root, "skills/bazi-daily/SKILL.md"), "test rules");
  fs.writeFileSync(path.join(dir, "rules.md"), "test rules");
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
function generator({ base = {}, day = {}, review = {} } = {}) {
  const calls = [];
  return {
    calls,
    generate: async ({ phase }) => {
      calls.push(phase);
      return JSON.stringify(
        phase === "natal"
          ? { ...natal, ...base }
          : phase === "daily"
            ? { ...report, ...day }
            : { verdict: "agree", reason: "测试复核解释", ...review },
      );
    },
  };
}
test("ordinary report is interpreted, stays silent, and reuses cached baseline and date", async () => {
  const x = setup(),
    g = generator();
  try {
    const f = await assessBazi(profile, {
      root: x.root,
      date: "2026-12-07",
      generate: g.generate,
    });
    assert.equal(f.assessment.summary, report.summary);
    assert.equal(f.shouldNotify, false);
    assert.deepEqual(g.calls, ["natal", "daily"]);
    const repeat = await assessBazi(profile, {
      root: x.root,
      date: "2026-12-07",
      generate: g.generate,
    });
    assert.deepEqual(repeat, f);
    assert.deepEqual(g.calls, ["natal", "daily"]);
    await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    assert.deepEqual(g.calls, ["natal", "daily", "daily"]);
  } finally {
    x.cleanup();
  }
});
test("exceptional candidate requires a separate agreeing review", async () => {
  const x = setup(),
    g = generator({
      day: { level: "very_auspicious", whyToday: "测试中的当日独立触发。" },
    });
  try {
    const f = await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    assert.equal(f.shouldNotify, true);
    assert.equal(f.notification.level, "very_auspicious");
    assert.deepEqual(g.calls, ["natal", "daily", "review"]);
  } finally {
    x.cleanup();
  }
});
test("review downgrade prevents any alert", async () => {
  const x = setup(),
    g = generator({
      day: { level: "very_inauspicious" },
      review: { verdict: "downgrade" },
    });
  try {
    const f = await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    assert.equal(f.shouldNotify, false);
    assert.equal(f.assessment.review, "downgrade");
  } finally {
    x.cleanup();
  }
});
test("unknown natal strength never authorizes an exceptional candidate", async () => {
  for (const base of [{ strength: "uncertain" }]) {
    const x = setup(),
      g = generator({ base, day: { level: "very_auspicious" } });
    try {
      const f = await assessBazi(profile, {
        root: x.root,
        date: "2026-12-08",
        generate: g.generate,
      });
      assert.equal(f.shouldNotify, false);
      assert.ok(!g.calls.includes("review"));
    } finally {
      x.cleanup();
    }
  }
});
test("missing today source, disagreements and term boundaries all block alert", async () => {
  for (const [date, day] of [
    ["2026-12-08", { evidenceIds: ["natal.month", "year"] }],
    ["2026-12-08", { disputes: ["判断有分歧"] }],
    ["2026-02-04", {}],
  ]) {
    const x = setup(),
      g = generator({ day: { level: "very_auspicious", ...day } });
    try {
      assert.equal(
        (
          await assessBazi(profile, {
            root: x.root,
            date,
            generate: g.generate,
          })
        ).shouldNotify,
        false,
      );
    } finally {
      x.cleanup();
    }
  }
});
test("invented facts and private data are rejected instead of delivered", async () => {
  for (const day of [
    { evidenceIds: ["natal.invented"] },
    { summary: "private-example-city" },
    { summary: "2005-12-23" },
    { summary: '<at id="someone">x</at>' },
  ]) {
    const x = setup(),
      g = generator({ day });
    try {
      await assert.rejects(
        assessBazi(profile, {
          root: x.root,
          date: "2026-12-08",
          generate: g.generate,
        }),
      );
    } finally {
      x.cleanup();
    }
  }
});
test("schema errors and model failures never become ordinary successful reports", async () => {
  const x = setup();
  try {
    await assert.rejects(
      assessBazi(profile, {
        root: x.root,
        date: "2026-12-08",
        generate: async () => "{bad",
      }),
    );
    await assert.rejects(
      assessBazi(profile, {
        root: x.root,
        date: "2026-12-08",
        generate: async () => {
          throw Error("provider failed");
        },
      }),
    );
  } finally {
    x.cleanup();
  }
});
test("concurrent requests share the same assessment", async () => {
  const x = setup(),
    g = generator();
  try {
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        assessBazi(profile, {
          root: x.root,
          date: "2026-12-08",
          generate: g.generate,
        }),
      ),
    );
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(g.calls, ["natal", "daily"]);
  } finally {
    x.cleanup();
  }
});
test("rules change invalidates natal and daily cache", async () => {
  const x = setup(),
    g = generator();
  try {
    await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    fs.appendFileSync(
      path.join(x.root, "skills/bazi-daily/references/rules.md"),
      " changed",
    );
    await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    assert.deepEqual(g.calls, ["natal", "daily", "natal", "daily"]);
  } finally {
    x.cleanup();
  }
});
test("baseline qualifications must be addressed by daily interpretation and review, not block all dates permanently", async () => {
  const x = setup(),
    g = generator({
      base: { disputes: ["两种合理本命解释"] },
      day: {
        level: "very_auspicious",
        baselineDisputesResolution: "测试中两种解释下当日方向一致。",
      },
    });
  try {
    const f = await assessBazi(profile, {
      root: x.root,
      date: "2026-12-08",
      generate: g.generate,
    });
    assert.equal(f.shouldNotify, true);
    assert.deepEqual(g.calls, ["natal", "daily", "review"]);
  } finally {
    x.cleanup();
  }
});
