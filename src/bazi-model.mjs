import { createAgent } from "./agent.mjs";
import { assessBazi } from "./bazi-assessment.mjs";
import { readBirthProfile, assertFortuneOwner } from "./divination-profile.mjs";
export function baziGenerator(appId) {
  const agent = createAgent(appId);
  return ({ phase, prompt, schema }) =>
    agent.run(prompt, {
      chatId: "bazi-private-assessment",
      chatType: "p2p",
      summaryMode: true,
      scopeTag: "bazi-" + phase,
      responseSchema: schema,
      signal: AbortSignal.timeout(150000),
    });
}
export function assessedFortuneForOwner(root, identity, options = {}) {
  const profile = readBirthProfile(root);
  assertFortuneOwner(profile, identity);
  return assessBazi(profile, {
    root,
    ...options,
    generate: baziGenerator(identity.app),
  });
}
