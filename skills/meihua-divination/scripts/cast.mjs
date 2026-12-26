import { meihua } from "../../../src/divination.mjs";
try {
  if (process.argv.length > 3) throw Error("只接受一个JSON对象参数");
  const input = JSON.parse(process.argv[2] || "{}");
  if (
    !input ||
    Array.isArray(input) ||
    typeof input !== "object" ||
    Object.keys(input).some((k) => !["at", "numbers"].includes(k))
  )
    throw Error("参数须为仅包含at或numbers的JSON对象");
  console.log(JSON.stringify(meihua(input), null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
