/**
 * 自动对局模拟器（纯数值，无 DOM）。
 *
 * 模拟策略：每一回合在有限的手牌/能量内做带前瞻的枚举搜索，选择“结束回合后”
 * 局面估值最高的出牌序列；奖励选择按卡牌的 draftScore 启发式。
 * 它不是最优解，也不代表真人玩家；用于展示数值模型如何做相对比较与回归。
 */

import { CARDS, CONFIG, ENCOUNTERS } from "./content.js";
import {
  canPlay,
  chooseReward,
  endTurn,
  getIntent,
  playCard,
  runSummary,
  startRun,
} from "./engine.js";

const WIN_SCORE = 1e8;
const LOSS_SCORE = -1e8;

function cloneState(state) {
  return structuredClone(state);
}

/**
 * 判断一个局面的启发式价值。
 * 进入战斗状态时，state 是“玩家回合开始”或“玩家回合中”。
 */
export function stateValue(state) {
  if (state.phase === "runWon") {
    return WIN_SCORE + state.player.hp * 100 - state.metrics.turns * 8;
  }
  if (state.phase === "reward") {
    return WIN_SCORE * 0.8 + state.player.hp * 100 - state.metrics.turns * 8;
  }
  if (state.phase === "runLost") {
    return LOSS_SCORE + state.enemy.hp * 100 + state.encounterIndex * 1000;
  }
  return (
    state.player.hp * 100 -
    state.enemy.hp * 30 +
    state.enemy.burn * 32 +
    state.player.block * 2
  );
}

function considerCandidate(candidate, best) {
  const score = stateValue(candidate);
  if (score > best.score) {
    best.score = score;
    best.state = candidate;
  }
}

/**
 * 深度优先枚举当前回合所有可打出序列，并考虑“立即结束回合”。
 * 返回的是执行完最优序列并结束回合后的 state（可能是下个玩家回合，
 * 也可能是 reward / runWon / runLost）。
 */
export function playBestTurn(initialState) {
  const best = { score: -Infinity, state: null };

  function search(state) {
    // 分支 0：立即结束回合
    const stopped = cloneState(state);
    endTurn(stopped);
    considerCandidate(stopped, best);

    // 当前回合内不可能超过的最大分（runWon 最优）时无需继续搜。
    if (best.score >= WIN_SCORE && best.state?.phase === "runWon") return;

    // 只尝试每种不同的牌一次，减少同牌名的对称分支。
    const triedDefIds = new Set();
    for (const instance of state.hand) {
      if (triedDefIds.has(instance.id)) continue;
      triedDefIds.add(instance.id);
      if (!canPlay(state, instance.uid)) continue;

      const next = cloneState(state);
      playCard(next, instance.uid);
      if (next.phase === "battle") {
        search(next);
      } else {
        considerCandidate(next, best);
      }
    }
  }

  search(initialState);
  return best.state;
}

export function pickReward(state) {
  let bestIndex = 0;
  let bestScore = -Infinity;
  state.rewards.forEach((id, index) => {
    const score = CARDS[id]?.draftScore ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });
  return bestIndex;
}

export function simulateRun(seed, modifiers = {}) {
  const state = startRun(seed, { modifiers });
  const hpAfterEncounter = [];
  let safety = 0;

  while (state.phase === "battle" || state.phase === "reward") {
    safety += 1;
    if (safety > 120) {
      throw new Error(`模拟未终止：seed=${seed}，phase=${state.phase}`);
    }

    if (state.phase === "reward") {
      hpAfterEncounter.push(state.player.hp);
      chooseReward(state, pickReward(state));
      continue;
    }

    const next = playBestTurn(state);
    // 用返回值覆盖原 state（同一回合的最优后继）。
    Object.assign(state, next);
  }

  if (state.phase === "runWon") hpAfterEncounter.push(state.player.hp);

  return {
    seed,
    ...runSummary(state),
    deck: [...state.deck],
    cleared: state.phase === "runWon" ? ENCOUNTERS.length : state.encounterIndex,
    hpAfterEncounter,
  };
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * @param {{runs?: number, seedStart?: number}} options
 */
export function simulateBatch({
  runs = 500,
  seedStart = 20261231,
  modifiers = {},
} = {}) {
  const results = [];
  for (let i = 0; i < runs; i++) {
    results.push(simulateRun((seedStart + i) >>> 0, modifiers));
  }

  const wins = results.filter((r) => r.won);
  const clearCounts = ENCOUNTERS.map(
    (_, idx) => results.filter((r) => r.cleared > idx).length
  );
  const hpAfter = ENCOUNTERS.map((_, idx) => {
    const arr = results.map((r) => r.hpAfterEncounter[idx]).filter((x) => Number.isFinite(x));
    return arr.length ? round(mean(arr), 1) : null;
  });

  const totalDamage = mean(results.map((r) => r.damageDealt));
  const burnDamage = mean(results.map((r) => r.burnDamage));
  const totalEnergy = mean(results.map((r) => r.energySpent));

  return {
    runs,
    seedStart,
    policy: "lookahead-greedy-v1",
    modifiers: { enemyHpMult: 1, enemyAttackMult: 1, healBonus: 0, ...modifiers },
    winRate: round((wins.length / runs) * 100, 1),
    wins: wins.length,
    clearRates: clearCounts.map((n) => round((n / runs) * 100, 1)),
    avgHpAfterEncounter: hpAfter,
    avgTurns: round(mean(results.map((r) => r.turns)), 1),
    avgTurnsOnWins: wins.length ? round(mean(wins.map((r) => r.turns)), 1) : null,
    avgHpOnWins: wins.length ? round(mean(wins.map((r) => r.hp)), 1) : null,
    avgCardsPlayed: round(mean(results.map((r) => r.cardsPlayed)), 1),
    avgEnergySpent: round(totalEnergy, 1),
    avgDamageDealt: round(totalDamage, 1),
    avgDamageTaken: round(mean(results.map((r) => r.damageTaken)), 1),
    avgDamageBlocked: round(mean(results.map((r) => r.damageBlocked)), 1),
    avgBurnApplied: round(mean(results.map((r) => r.burnApplied)), 1),
    dmgPerEnergy: totalEnergy ? round(totalDamage / totalEnergy, 2) : 0,
    burnShare: totalDamage ? round((burnDamage / totalDamage) * 100, 1) : 0,
    avgBurnTickDamage: round(mean(results.map((r) => r.burnTickDamage)), 1),
    avgBurnDetonateDamage: round(mean(results.map((r) => r.burnDetonateDamage)), 1),
    avgCardDamage: round(mean(results.map((r) => r.cardDamage)), 1),
  };
}

if (
  typeof process !== "undefined" &&
  process.argv?.[1]?.endsWith("simulator.js")
) {
  const start = Date.now();
  const runsArg = Number(process.argv[2] || 300);
  const result = simulateBatch({ runs: runsArg });
  const elapsed = Date.now() - start;
  console.log(JSON.stringify({ ...result, elapsedMs: elapsed }, null, 2));
}
