import lunar from "lunar-javascript";
import { birthChart, localParts, tenGod } from "./divination.mjs";
const { Solar } = lunar;
const STEMS = "甲乙丙丁戊己庚辛壬癸";
const ELEMENTS = ["木", "火", "土", "金", "水"];
const element = (stem) => ELEMENTS[Math.floor(STEMS.indexOf(stem) / 2)];
const pair = (list, a, b) =>
  a !== b && list.some((p) => p.includes(a) && p.includes(b));
const CLASHES = ["子午", "丑未", "寅申", "卯酉", "辰戌", "巳亥"];
const COMBINES = ["子丑", "寅亥", "卯戌", "辰酉", "巳申", "午未"];
function fromStamp(stamp) {
  const p = stamp.split(/[- :]/).map(Number);
  return Solar.fromYmdHms(...p);
}
function targetSolar(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw Error("日期须为YYYY-MM-DD");
  const [y, m, d] = date.split("-").map(Number),
    check = new Date(Date.UTC(y, m - 1, d));
  if (
    y < 1900 ||
    y > 2100 ||
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  )
    throw Error("日期无效或超出支持范围");
  return Solar.fromYmdHms(y, m, d, 12, 0, 0);
}

// Private structural material, NOT a validated auspiciousness judgement.
export function baziContext(profile, { date = localParts().date } = {}) {
  if (!["male", "female"].includes(profile?.chartSex))
    throw Error("排大运需本人确认chartSex：male或female");
  const birth = birthChart(profile),
    source = fromStamp(birth.solar),
    today = targetSolar(date);
  if (today.subtractMinute(source) < 0) throw Error("查询日期早于出生日期");
  const natal = source.getLunar().getEightChar();
  natal.setSect(2);
  const current = today.getLunar().getEightChar();
  current.setSect(2);
  const yun = natal.getYun(profile.chartSex === "male" ? 1 : 0, 2),
    firstStart = yun.getStartSolar();
  const cycles = yun
    .getDaYun(23)
    .filter((d) => d.getIndex() > 0)
    .map((d) => {
      const start = firstStart.nextYear((d.getIndex() - 1) * 10),
        end = firstStart.nextYear(d.getIndex() * 10);
      return {
        index: d.getIndex(),
        ganZhi: d.getGanZhi(),
        start: start.toYmdHms(),
        endExclusive: end.toYmdHms(),
        active:
          today.subtractMinute(start) >= 0 && today.subtractMinute(end) < 0,
      };
    });
  const pillars = ["Year", "Month", "Day", "Time"].map((key, i) => ({
    position: ["年", "月", "日", "时"][i],
    ganZhi: natal["get" + key](),
    stemTenGod:
      i === 2 ? "日主" : tenGod(birth.dayMaster, natal["get" + key + "Gan"]()),
    hiddenStems: natal["get" + key + "HideGan"]().map((stem) => ({
      stem,
      element: element(stem),
      tenGod: tenGod(birth.dayMaster, stem),
    })),
  }));
  const active = cycles.find((c) => c.active) || null;
  const [year, month, day] = date.split("-").map(Number);
  const dayStart = Solar.fromYmdHms(year, month, day, 0, 0, 0)
    .getLunar()
    .getEightChar();
  dayStart.setSect(2);
  const dayEnd = Solar.fromYmdHms(year, month, day, 23, 59, 59)
    .getLunar()
    .getEightChar();
  dayEnd.setSect(2);
  const boundaryDay = {
    transitions: Object.entries(today.getLunar().getJieQiTable())
      .filter(
        ([name, at]) => /[\u4e00-\u9fff]/.test(name) && at.toYmd() === date,
      )
      .map(([name, at]) => ({ name, at: at.toYmdHms() })),
    cycleChanges: cycles.some(
      (c) =>
        c.start.slice(0, 10) === date || c.endExclusive.slice(0, 10) === date,
    ),
    yearChanges: dayStart.getYear() !== dayEnd.getYear(),
    monthChanges: dayStart.getMonth() !== dayEnd.getMonth(),
    before: { year: dayStart.getYear(), month: dayStart.getMonth() },
    after: { year: dayEnd.getYear(), month: dayEnd.getMonth() },
    note: "节气及交运切换日不可把中午柱当成全天不变；transitions列出当天节气时刻",
  };
  const layers = [
    { layer: "大运", ganZhi: active?.ganZhi || null },
    { layer: "流年", ganZhi: current.getYear() },
    { layer: "流月", ganZhi: current.getMonth() },
    { layer: "流日", ganZhi: current.getDay() },
  ];
  const relations = [];
  for (const l of layers.filter((l) => l.ganZhi))
    for (const p of pillars) {
      const facts = [];
      if (pair(CLASHES, l.ganZhi[1], p.ganZhi[1])) facts.push("地支相冲");
      if (pair(COMBINES, l.ganZhi[1], p.ganZhi[1]))
        facts.push("地支六合（不等于合化成立）");
      if (
        Math.abs(STEMS.indexOf(l.ganZhi[0]) - STEMS.indexOf(p.ganZhi[0])) === 5
      )
        facts.push("天干五合（不等于合化成立）");
      if (l.ganZhi === p.ganZhi) facts.push("干支同柱");
      if (facts.length)
        relations.push({ layer: l.layer, natalPosition: p.position, facts });
    }
  const rootEvidence = pillars.flatMap((p) =>
    p.hiddenStems
      .filter((s) => s.element === element(birth.dayMaster))
      .map((s) => ({
        position: p.position,
        branch: p.ganZhi[1],
        hiddenStem: s.stem,
      })),
  );
  return {
    date,
    methodVersion: "bazi-context-v1",
    conventions: {
      timezone: "Asia/Shanghai",
      dayBoundarySect: 2,
      startAgeSect: 2,
      yearBoundary: "立春",
      monthBoundary: "节",
      dayEvaluationTime: "12:00",
      solarTimeCorrection: false,
      cycleBoundary: "按起运时刻每十个公历年切换；端点含起不含止",
    },
    natal: {
      dayMaster: birth.dayMaster,
      monthBranch: natal.getMonthZhi(),
      pillars,
      rootEvidence,
    },
    luck: {
      chartSex: profile.chartSex,
      direction: yun.isForward() ? "顺行" : "逆行",
      firstStart: firstStart.toYmdHms(),
      offset: {
        years: yun.getStartYear(),
        months: yun.getStartMonth(),
        days: yun.getStartDay(),
        hours: yun.getStartHour(),
      },
      currentCycle: active,
      cycles,
    },
    layers,
    relations,
    boundaryDay,
    assessment: {
      status: "not_implemented",
      missing: [
        "旺衰与格局的解释规则",
        "调候、扶抑、通关等喜忌依据及分歧处理",
        "跨运年/月/日的综合结论与通知门槛",
      ],
      shouldNotify: false,
    },
    privacy: "含完整本命资料，仅限本人私密核对，不作群卡片材料",
    limitations:
      "这里只计算传统排盘结构；通根不等于身旺，六合不等于合化，财官不等于好运。不能据此预测真实福祸。",
  };
}
