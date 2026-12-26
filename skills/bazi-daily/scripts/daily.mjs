import { baziContext } from "../../../src/bazi-context.mjs";
import { dailyFortune, birthChart } from "../../../src/divination.mjs";
import { readBirthProfile } from "../../../src/divination-profile.mjs";
import { assessedFortuneForOwner } from "../../../src/bazi-model.mjs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../../", import.meta.url));
try {
  const args = process.argv.slice(2);
  let mode = "facts",
    date;
  if (args[0] === "--assess") {
    mode = "assess";
    args.shift();
  } else if (args[0] === "--chart" || args[0] === "--context") {
    mode = args.shift().slice(2);
  }
  if (args.length) {
    if (
      !["facts", "assess"].includes(mode) ||
      args.length !== 2 ||
      args[0] !== "--date" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(args[1])
    )
      throw Error(
        "用法：daily.mjs [--assess [--date YYYY-MM-DD] | --date YYYY-MM-DD | --chart | --context]",
      );
    date = args[1];
  }
  const p = readBirthProfile(root),
    options = date ? { date } : {};
  const result =
    mode === "chart"
      ? birthChart(p)
      : mode === "context"
        ? baziContext(p)
        : mode === "assess"
          ? await assessedFortuneForOwner(
              root,
              { app: p.owner?.app, user: p.owner?.user, owner: true },
              options,
            )
          : dailyFortune(p, options);
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
