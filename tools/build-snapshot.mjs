/**
 * 生成“数衡台”的基线快照。
 * 用同一批种子生成可复现的模拟统计，避免数值页面依赖手写展示数据。
 */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { simulateBatch } from "../src/simulator.js";

const here = dirname(fileURLToPath(import.meta.url));
const started = Date.now();

const baseline = simulateBatch({ runs: 500, seedStart: 20261231 });
const sandboxBaseline = simulateBatch({ runs: 120, seedStart: 20261231 });

delete baseline.elapsedMs;
delete sandboxBaseline.elapsedMs;

const snapshot = {
  generatedAt: new Date().toISOString(),
  engine: "ember-ledger-0.1.0",
  baseline,
  sandboxBaseline,
  sandboxRuns: 120,
  seeds: "20261231 起连续种子；固定种子保证可复现",
  note: "自动策略采用当前回合的有限前瞻枚举，不是最优解，也不代表真人玩家。",
};

const outPath = join(here, "..", "src", "snapshot.js");
const content =
  "// 此文件由 tools/build-snapshot.mjs 生成。修改数值后请重新运行 npm run snapshot。\n" +
  "export const SNAPSHOT = Object.freeze(" +
  JSON.stringify(snapshot, null, 2) +
  ");\n";
writeFileSync(outPath, content, "utf8");

console.log(
  JSON.stringify(
    {
      saved: outPath,
      baselineWinRate: baseline.winRate,
      runs: baseline.runs,
      elapsedMs: Date.now() - started,
    },
    null,
    2
  )
);
