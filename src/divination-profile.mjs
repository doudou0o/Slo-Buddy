import fs from "node:fs";
import path from "node:path";
import { birthChart, dailyFortune } from "./divination.mjs";

export function readBirthProfile(root) {
  const file = path.join(root, ".private", "divination", "profile.json");
  if (!fs.existsSync(file))
    throw Error(
      "尚未配置个人出生档案，请在 Codex 私密对话中提供出生日期、时分和城市",
    );
  try {
    const profile = JSON.parse(fs.readFileSync(file, "utf8"));
    birthChart(profile);
    return profile;
  } catch {
    throw Error("个人出生档案校验失败，请本人在 Codex 私密对话中核对");
  }
}

export function assertFortuneOwner(profile, { app, user, owner }) {
  if (
    owner !== true ||
    !profile.owner ||
    profile.owner.app !== app ||
    profile.owner.user !== user
  ) {
    throw Error("此八字档案仅供已绑定的本人查询");
  }
}

export function fortuneForOwner(root, identity, options) {
  const profile = readBirthProfile(root);
  assertFortuneOwner(profile, identity);
  return dailyFortune(profile, options);
}
