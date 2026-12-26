import lunar from "lunar-javascript";
const { Solar, Lunar } = lunar;
const stems = "甲乙丙丁戊己庚辛壬癸",
  branches = "子丑寅卯辰巳午未申酉戌亥";
const trigrams = [
  ["乾", "天", 7, "金"],
  ["兑", "泽", 3, "金"],
  ["离", "火", 5, "火"],
  ["震", "雷", 1, "木"],
  ["巽", "风", 6, "木"],
  ["坎", "水", 2, "水"],
  ["艮", "山", 4, "土"],
  ["坤", "地", 0, "土"],
];
const names = [
  ["乾", "履", "同人", "无妄", "姤", "讼", "遁", "否"],
  ["夬", "兑", "革", "随", "大过", "困", "咸", "萃"],
  ["大有", "睽", "离", "噬嗑", "鼎", "未济", "旅", "晋"],
  ["大壮", "归妹", "丰", "震", "恒", "解", "小过", "豫"],
  ["小畜", "中孚", "家人", "益", "巽", "涣", "渐", "观"],
  ["需", "节", "既济", "屯", "井", "坎", "蹇", "比"],
  ["大畜", "损", "贲", "颐", "蛊", "蒙", "艮", "剥"],
  ["泰", "临", "明夷", "复", "升", "师", "谦", "坤"],
];
export function localParts(at = new Date(), timezone = "Asia/Shanghai") {
  const d = new Date(at);
  if (!Number.isFinite(+d)) throw Error("时间无效");
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour,
    minute: +p.minute,
    second: +p.second,
    date: `${p.year}-${p.month}-${p.day}`,
    timezone,
  };
}
function solar(p) {
  for (const [key, max] of [
    ["hour", 23],
    ["minute", 59],
    ["second", 59],
  ])
    if (
      p[key] !== undefined &&
      (!Number.isInteger(p[key]) || p[key] < 0 || p[key] > max)
    )
      throw Error("时分秒无效");
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  if (
    p.year < 1900 ||
    p.year > 2100 ||
    d.getUTCFullYear() !== p.year ||
    d.getUTCMonth() + 1 !== p.month ||
    d.getUTCDate() !== p.day
  )
    throw Error("公历日期无效或超出1900—2100范围");
  return Solar.fromYmdHms(
    p.year,
    p.month,
    p.day,
    p.hour ?? 0,
    p.minute ?? 0,
    p.second ?? 0,
  );
}
function pillars(l) {
  const e = l.getEightChar();
  e.setSect(2);
  return [e.getYear(), e.getMonth(), e.getDay(), e.getTime()];
}
export function birthChart(profile) {
  if (profile?.calendar !== "solar" && profile?.calendar !== "lunar")
    throw Error("出生历法须为solar或lunar");
  for (const k of ["year", "month", "day", "hour", "minute"])
    if (!Number.isInteger(profile[k])) throw Error("缺少出生日期或时分");
  if (
    profile.month < 1 ||
    profile.month > 12 ||
    profile.day < 1 ||
    profile.day > 31 ||
    (profile.leap !== undefined && typeof profile.leap !== "boolean")
  )
    throw Error("出生月日或闰月标记无效");
  if (profile.calendar === "solar" && profile.leap)
    throw Error("公历不能标记闰月");
  if (
    profile.year < 1900 ||
    profile.year > 2100 ||
    profile.hour < 0 ||
    profile.hour > 23 ||
    profile.minute < 0 ||
    profile.minute > 59
  )
    throw Error("出生时间超出支持范围");
  if (profile.timezone !== "Asia/Shanghai")
    throw Error("当前排盘口径仅支持北京时间，请先换算并确认");
  const l =
    profile.calendar === "solar"
      ? solar(profile).getLunar()
      : Lunar.fromYmdHms(
          profile.year,
          profile.leap ? -Math.abs(profile.month) : profile.month,
          profile.day,
          profile.hour,
          profile.minute,
          0,
        );
  return {
    solar: l.getSolar().toYmdHms(),
    lunar: {
      year: l.getYear(),
      month: l.getMonth(),
      day: l.getDay(),
      text: l.toString(),
    },
    pillars: pillars(l),
    dayMaster: pillars(l)[2][0],
    convention:
      "北京时间；立春换年、节气定月；sect=2（零点换日）；不校正真太阳时、不合参大运喜用",
  };
}
function hexagram(bits) {
  const lo = trigrams.findIndex((x) => x[2] === (bits & 7)),
    up = trigrams.findIndex((x) => x[2] === bits >> 3);
  return {
    name: names[up][lo],
    upper: trigrams[up][0],
    lower: trigrams[lo][0],
    image: trigrams[up][1] + trigrams[lo][1],
    linesBottomUp: Array.from({ length: 6 }, (_, i) => (bits >> i) & 1),
    bits,
  };
}
const mod = (n, d) => (n - 1) % d;
export function meihua({ at = new Date(), numbers } = {}) {
  if (
    !(at instanceof Date) &&
    !(
      typeof at === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        at,
      )
    )
  )
    throw Error("起卦时间须为含时区的ISO时间");
  if (typeof at === "string") {
    const v = at.slice(0, 19).split(/[-T:]/).map(Number);
    solar({
      year: v[0],
      month: v[1],
      day: v[2],
      hour: v[3],
      minute: v[4],
      second: v[5],
    });
  }
  const p = localParts(at),
    l = solar(p).getLunar();
  let up, lo, moving, basis;
  if (numbers !== undefined) {
    if (
      !Array.isArray(numbers) ||
      numbers.length !== 3 ||
      numbers.some((n) => !Number.isSafeInteger(n) || n < 1 || n > 1e9)
    )
      throw Error("报数起卦需要三个1至10亿的正整数");
    [up, lo, moving] = [
      mod(numbers[0], 8),
      mod(numbers[1], 8),
      mod(numbers[2], 6) + 1,
    ];
    basis = { method: "三数起卦", numbers };
  } else {
    const yearBranch = branches.indexOf(l.getYearZhi()) + 1,
      hourBranch = (Math.floor((p.hour + 1) / 2) % 12) + 1,
      total = yearBranch + Math.abs(l.getMonth()) + l.getDay();
    up = mod(total, 8);
    lo = mod(total + hourBranch, 8);
    moving = mod(total + hourBranch, 6) + 1;
    basis = {
      method: "年月日时起卦",
      yearBranch,
      lunarMonth: Math.abs(l.getMonth()),
      lunarDay: l.getDay(),
      hourBranch,
      leapMonthAsSameMonth: true,
    };
  }
  const bits = trigrams[up][2] * 8 + trigrams[lo][2],
    body = trigrams[moving <= 3 ? up : lo],
    use = trigrams[moving <= 3 ? lo : up];
  const generating = { 木: "火", 火: "土", 土: "金", 金: "水", 水: "木" },
    controlling = { 木: "土", 土: "水", 水: "火", 火: "金", 金: "木" };
  const relation =
    body[3] === use[3]
      ? "体用比和"
      : generating[use[3]] === body[3]
        ? "用生体"
        : generating[body[3]] === use[3]
          ? "体生用"
          : controlling[use[3]] === body[3]
            ? "用克体"
            : "体克用";
  return {
    at: new Date(at).toISOString(),
    local: p,
    basis,
    original: hexagram(bits),
    mutual: hexagram(((bits >> 1) & 7) | (((bits >> 2) & 7) << 3)),
    changed: hexagram(bits ^ (1 << (moving - 1))),
    movingLine: moving,
    body: { trigram: body[0], element: body[3] },
    use: { trigram: use[0], element: use[3] },
    relation,
    note: "传统术数参考，不代表事情的客观概率；同一问题沿用首次起卦，不为得到喜欢的答案反复起卦。",
  };
}
export function tenGod(master, stem) {
  if (
    !stems.includes(master) ||
    master.length !== 1 ||
    !stems.includes(stem) ||
    stem.length !== 1
  )
    throw Error("天干无效");
  const a = stems.indexOf(master),
    b = stems.indexOf(stem),
    ae = Math.floor(a / 2),
    be = Math.floor(b / 2),
    same = a % 2 === b % 2;
  return [
    ["比肩", "劫财"],
    ["食神", "伤官"],
    ["偏财", "正财"],
    ["七杀", "正官"],
    ["偏印", "正印"],
  ][(be - ae + 5) % 5][same ? 0 : 1];
}
const combines = ["子丑", "寅亥", "卯戌", "辰酉", "巳申", "午未"];
const clashes = ["子午", "丑未", "寅申", "卯酉", "辰戌", "巳亥"];
function pair(list, a, b) {
  return a !== b && list.some((x) => x.includes(a) && x.includes(b));
}
function peach(branch) {
  return ["申子辰", "寅午戌", "亥卯未", "巳酉丑"]
    .map((g, i) => (g.includes(branch) ? "酉卯子午"[i] : null))
    .find(Boolean);
}
export function dailyFortune(profile, { date = localParts().date } = {}) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw Error("日期须为YYYY-MM-DD");
  const chart = birthChart(profile),
    [y, m, d] = date.split("-").map(Number),
    today = solar({ year: y, month: m, day: d, hour: 12 }).getLunar(),
    day = pillars(today)[2],
    native = chart.pillars,
    master = chart.dayMaster,
    dayBranch = native[2][1],
    todayBranch = day[1],
    god = tenGod(master, day[0]);
  const noble = {
    甲: "丑未",
    戊: "丑未",
    庚: "丑未",
    乙: "子申",
    己: "子申",
    丙: "亥酉",
    丁: "亥酉",
    壬: "卯巳",
    癸: "卯巳",
    辛: "寅午",
  }[master].includes(todayBranch);
  const stemCombine =
    Math.abs(stems.indexOf(master) - stems.indexOf(day[0])) === 5;
  const dayCombine = pair(combines, dayBranch, todayBranch),
    dayClash = pair(clashes, dayBranch, todayBranch),
    peachSignal =
      peach(dayBranch) === todayBranch || peach(native[0][1]) === todayBranch;
  const clashPillars = native
    .map((p, i) =>
      pair(clashes, p[1], todayBranch) ? ["年", "月", "日", "时"][i] : null,
    )
    .filter(Boolean);
  const duplicate = native
    .map((p, i) => (p === day ? ["年", "月", "日", "时"][i] : null))
    .filter(Boolean);
  const evidence = [
    `流日${day}，对日主为${god}`,
    noble ? "日主天乙贵人落在流日支" : null,
    stemCombine ? "流日天干与日主五合" : null,
    dayCombine ? "流日支与日支六合" : null,
    peachSignal ? "年支或日支咸池桃花落在流日支" : null,
    clashPillars.length ? `流日支冲本命${clashPillars.join("、")}支` : null,
    duplicate.length ? `流日与本命${duplicate.join("、")}柱伏吟` : null,
  ].filter(Boolean);
  const branchGod = tenGod(
    master,
    "癸己甲乙戊丙丁己庚辛戊壬"[branches.indexOf(todayBranch)],
  );
  const stemControlsMaster =
    (Math.floor(stems.indexOf(master) / 2) -
      Math.floor(stems.indexOf(day[0]) / 2) +
      5) %
      5 ===
    2;
  if (stemControlsMaster)
    evidence.push("流日天干五行克日主（仅作压力提示，不直接判凶）");
  if (/^(正财|偏财)$/.test(god) && /^(正财|偏财)$/.test(branchGod))
    evidence.push("流日干支主气均为财星（非收益预测）");
  // These counts describe observations, not auspiciousness or severity.
  // One clash is one observation, even when several natal pillars repeat it.
  const supportIds = [
    noble && "noble",
    stemCombine && "stem-combine",
    dayCombine && "day-combine",
  ].filter(Boolean);
  const observation = (category, active, ids) => ({
    category,
    evidenceIds: active ? ids : [],
    evidenceCount: active ? ids.length : 0,
  });
  const signals = [
    observation("财运", /^(正财|偏财)$/.test(god), [
      "wealth-star",
      ...supportIds,
    ]),
    observation("事业", /官|杀|印/.test(god), ["career-star", ...supportIds]),
    observation("人缘与桃花", peachSignal, ["peach", ...supportIds]),
    observation(
      "谨慎行事",
      true,
      [
        clashPillars.length > 0 && "branch-clash",
        stemControlsMaster && "stem-controls-master",
        duplicate.length > 0 && "same-pillar",
      ].filter(Boolean),
    ),
  ];
  // The current engine computes flow-day relationships only. A numeric count
  // cannot substitute for the comprehensive assessment this alert requires.
  const strong = [],
    shouldNotify = false;
  const notification = {
    status: "insufficient_context",
    level: "unassessed",
    reason:
      "当前仅实现简化流日，尚未合参旺衰、喜忌、大运与流年，不能判断大吉或大凶；保持静默",
  };
  return {
    date,
    day,
    tenGod: god,
    signals,
    strong,
    shouldNotify,
    notification,
    evidence,
    methodVersion: "flow-day-v2",
    limitations:
      "简化流日仅供手动参考；关系数量不是吉凶强度，尚未实现综合判定，不触发大吉大凶主动通知。",
  };
}
