// 此文件由 tools/build-snapshot.mjs 生成。修改数值后请重新运行 npm run snapshot。
export const SNAPSHOT = Object.freeze({
  "generatedAt": "2026-12-30T16:49:18.726Z",
  "engine": "ember-ledger-0.1.0",
  "baseline": {
    "runs": 500,
    "seedStart": 20261231,
    "policy": "lookahead-greedy-v1",
    "modifiers": {
      "enemyHpMult": 1,
      "enemyAttackMult": 1,
      "healBonus": 0
    },
    "winRate": 76.4,
    "wins": 382,
    "clearRates": [
      100,
      100,
      76.4
    ],
    "avgHpAfterEncounter": [
      57.1,
      47.4,
      8.5
    ],
    "avgTurns": 16.8,
    "avgTurnsOnWins": 16.8,
    "avgHpOnWins": 8.5,
    "avgCardsPlayed": 49.2,
    "avgEnergySpent": 48.7,
    "avgDamageDealt": 160.5,
    "avgDamageTaken": 64.4,
    "avgDamageBlocked": 95.9,
    "avgBurnApplied": 54.7,
    "dmgPerEnergy": 3.29,
    "burnShare": 52.7,
    "avgBurnTickDamage": 82.4,
    "avgBurnDetonateDamage": 2.3,
    "avgCardDamage": 75.9
  },
  "sandboxBaseline": {
    "runs": 120,
    "seedStart": 20261231,
    "policy": "lookahead-greedy-v1",
    "modifiers": {
      "enemyHpMult": 1,
      "enemyAttackMult": 1,
      "healBonus": 0
    },
    "winRate": 79.2,
    "wins": 95,
    "clearRates": [
      100,
      100,
      79.2
    ],
    "avgHpAfterEncounter": [
      57.2,
      47.8,
      8.4
    ],
    "avgTurns": 16.9,
    "avgTurnsOnWins": 16.9,
    "avgHpOnWins": 8.4,
    "avgCardsPlayed": 49.6,
    "avgEnergySpent": 49,
    "avgDamageDealt": 161.1,
    "avgDamageTaken": 64.1,
    "avgDamageBlocked": 97.4,
    "avgBurnApplied": 54.9,
    "dmgPerEnergy": 3.29,
    "burnShare": 52.5,
    "avgBurnTickDamage": 82.7,
    "avgBurnDetonateDamage": 1.9,
    "avgCardDamage": 76.5
  },
  "sandboxRuns": 120,
  "seeds": "20261231 起连续种子；固定种子保证可复现",
  "note": "自动策略采用当前回合的有限前瞻枚举，不是最优解，也不代表真人玩家。"
});
