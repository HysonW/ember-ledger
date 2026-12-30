/**
 * 《余烬账簿》纯规则引擎（无 DOM 依赖）。
 *
 * 设计目标：
 * 1. 浏览器 UI、自动模拟器和 Node 测试共用同一套规则。
 * 2. 所有随机性来自 state.rngState，因此同一种子可复现。
 * 3. 所有操作直接修改传入的 state，便于 UI 增量更新与模拟器克隆。
 */

import {
  CARDS,
  CONFIG,
  ENCOUNTERS,
  REWARD_POOL,
  STARTER_DECK,
  getCard,
} from "./content.js";

const UINT32 = 0xffffffff;

export function nextRandom(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffleInPlace(state, array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function emptyMetrics() {
  return {
    turns: 0,
    cardsPlayed: 0,
    energySpent: 0,
    energyGained: 0,
    damageDealt: 0,
    cardDamage: 0,
    burnTickDamage: 0,
    burnDetonateDamage: 0,
    blockGained: 0,
    damageBlocked: 0,
    damageTaken: 0,
    selfDamage: 0,
    burnApplied: 0,
    healed: 0,
  };
}

export function getEncounter(state) {
  return ENCOUNTERS[state.encounterIndex];
}

export function getIntent(state) {
  const encounter = getEncounter(state);
  const base = encounter.pattern[state.enemy.intentIndex % encounter.pattern.length];
  return Math.max(0, Math.round(base * state.modifiers.enemyAttackMult));
}

export function createStartingDeck() {
  return [...STARTER_DECK];
}

export function startRun(seed = (Date.now() >>> 0), options = {}) {
  const normalizedSeed = seed >>> 0;
  const state = {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    nextUid: 1,
    phase: "battle", // battle | reward | runWon | runLost
    encounterIndex: 0,
    turn: 0,
    deck: createStartingDeck(),
    drawPile: [],
    hand: [],
    discard: [],
    rewards: [],
    modifiers: {
      enemyHpMult: 1,
      enemyAttackMult: 1,
      healBonus: 0,
      ...(options.modifiers || {}),
    },
    player: {
      hp: CONFIG.maxHp,
      maxHp: CONFIG.maxHp,
      block: 0,
      energy: 0,
      maxEnergy: CONFIG.maxEnergy,
    },
    enemy: {
      hp: 0,
      maxHp: 0,
      burn: 0,
      intentIndex: 0,
    },
    metrics: emptyMetrics(),
  };
  return beginBattle(state);
}

export function beginBattle(state) {
  const encounter = ENCOUNTERS[state.encounterIndex];
  const scaledHp = Math.max(
    1,
    Math.round(encounter.maxHp * state.modifiers.enemyHpMult)
  );
  state.phase = "battle";
  state.turn = 0;
  state.rewards = [];
  state.player.block = 0;
  state.player.energy = 0;
  state.enemy = {
    hp: scaledHp,
    maxHp: scaledHp,
    burn: 0,
    intentIndex: 0,
  };
  state.hand = [];
  state.discard = [];
  state.drawPile = state.deck.map((id) => ({ uid: state.nextUid++, id }));
  shuffleInPlace(state, state.drawPile);
  startPlayerTurn(state);
  return state;
}

export function startPlayerTurn(state) {
  state.turn += 1;
  state.metrics.turns += 1;
  state.player.block = 0;
  state.player.energy = state.player.maxEnergy;
  drawCards(state, CONFIG.handSize);
  return state;
}

export function drawCards(state, count) {
  for (let i = 0; i < count; i++) {
    if (state.drawPile.length === 0) {
      if (state.discard.length === 0) break;
      state.drawPile = state.discard;
      state.discard = [];
      shuffleInPlace(state, state.drawPile);
    }
    const card = state.drawPile.pop();
    if (card) state.hand.push(card);
  }
  return state;
}

/**
 * 造成伤害并记录来源。返回实际扣除的敌人生命。
 */
export function dealDamage(state, amount, source = "card") {
  const value = Math.max(0, Math.floor(amount));
  const actual = Math.min(state.enemy.hp, value);
  if (actual <= 0) return 0;
  state.enemy.hp -= actual;
  state.metrics.damageDealt += actual;
  if (source === "tick") state.metrics.burnTickDamage += actual;
  else if (source === "detonate") state.metrics.burnDetonateDamage += actual;
  else state.metrics.cardDamage += actual;
  return actual;
}

export function canPlay(state, uid) {
  if (state.phase !== "battle") return false;
  const instance = state.hand.find((c) => c.uid === uid);
  if (!instance) return false;
  return getCard(instance.id).cost <= state.player.energy;
}

function applyCardEffects(state, card) {
  for (const effect of card.effects) {
    if (state.phase !== "battle") break;
    switch (effect.kind) {
      case "damage":
        dealDamage(state, effect.value, "card");
        break;
      case "damageIfBurning":
        if (state.enemy.burn > 0) dealDamage(state, effect.value, "card");
        break;
      case "block":
        state.player.block += effect.value;
        state.metrics.blockGained += effect.value;
        break;
      case "burn":
        state.enemy.burn += effect.value;
        state.metrics.burnApplied += effect.value;
        break;
      case "draw":
        drawCards(state, effect.value);
        break;
      case "gainEnergy":
        state.player.energy += effect.value;
        state.metrics.energyGained += effect.value;
        break;
      case "loseHp": {
        const actual = Math.min(state.player.hp, effect.value);
        state.player.hp -= actual;
        state.metrics.selfDamage += actual;
        if (state.player.hp <= 0) {
          state.player.hp = 0;
          state.phase = "runLost";
        }
        break;
      }
      case "doubleBurn": {
        const added = state.enemy.burn;
        state.enemy.burn += added;
        state.metrics.burnApplied += added;
        break;
      }
      case "detonate": {
        const amount = state.enemy.burn * effect.multiplier;
        state.enemy.burn = 0;
        dealDamage(state, amount, "detonate");
        break;
      }
      default:
        throw new Error(`未知效果：${effect.kind}`);
    }
  }
}

export function playCard(state, uid) {
  if (state.phase !== "battle") throw new Error("当前不在战斗中");
  const index = state.hand.findIndex((c) => c.uid === uid);
  if (index < 0) throw new Error("手牌中没有这张牌");
  const instance = state.hand[index];
  const card = getCard(instance.id);
  if (card.cost > state.player.energy) throw new Error("能量不足");

  state.hand.splice(index, 1);
  state.player.energy -= card.cost;
  state.metrics.energySpent += card.cost;
  state.metrics.cardsPlayed += 1;

  // 卡牌在结算期间不进入弃牌堆，避免“抽牌效果抽回自己”的歧义。
  applyCardEffects(state, card);
  state.discard.push(instance);

  if (state.phase === "runLost") return state;
  if (state.enemy.hp <= 0) {
    state.enemy.hp = 0;
    resolveVictory(state);
  }
  return state;
}

function rollRewards(state, count) {
  const pool = [...REWARD_POOL];
  shuffleInPlace(state, pool);
  return pool.slice(0, count);
}

export function resolveVictory(state) {
  state.player.block = 0; // 战斗结束，残留护盾不再保留
  if (state.encounterIndex === ENCOUNTERS.length - 1) {
    state.phase = "runWon";
    state.rewards = [];
  } else {
    state.phase = "reward";
    state.rewards = rollRewards(state, 3);
  }
  return state;
}

/**
 * 结束玩家回合：
 * 1. 弃掉所有手牌；
 * 2. 敌人回合开始，先结算灼痕（层数伤害，然后向下减半）；
 * 3. 若敌人存活则执行当前意图；
 * 4. 若双方仍存活，开始新的玩家回合。
 */
export function endTurn(state) {
  if (state.phase !== "battle") throw new Error("当前无法结束回合");

  if (state.hand.length > 0) {
    state.discard.push(...state.hand);
    state.hand = [];
  }

  if (state.enemy.burn > 0) {
    const stacks = state.enemy.burn;
    dealDamage(state, stacks, "tick");
    state.enemy.burn = Math.floor(stacks / 2);
    if (state.enemy.hp <= 0) {
      state.enemy.hp = 0;
      resolveVictory(state);
      return state;
    }
  }

  const incoming = getIntent(state);
  const blocked = Math.min(state.player.block, incoming);
  const taken = Math.max(0, incoming - blocked);
  state.metrics.damageBlocked += blocked;
  state.metrics.damageTaken += taken;
  state.player.hp = Math.max(0, state.player.hp - taken);
  state.enemy.intentIndex = (state.enemy.intentIndex + 1) % getEncounter(state).pattern.length;

  if (state.player.hp <= 0) {
    state.phase = "runLost";
    return state;
  }

  startPlayerTurn(state);
  return state;
}

export function chooseReward(state, index) {
  if (state.phase !== "reward") throw new Error("当前不在奖励选择阶段");
  const cardId = state.rewards[index];
  if (!cardId || !CARDS[cardId]) throw new Error("无效的奖励");
  state.deck.push(cardId);
  const healAmount = Math.max(
    0,
    CONFIG.healBetweenBattles + state.modifiers.healBonus
  );
  const actualHeal = Math.min(healAmount, state.player.maxHp - state.player.hp);
  state.player.hp += actualHeal;
  state.metrics.healed += actualHeal;
  state.encounterIndex += 1;
  state.rewards = [];
  return beginBattle(state);
}

export function playableCards(state) {
  return state.hand.filter((c) => getCard(c.id).cost <= state.player.energy);
}

export function burnProjection(stacks) {
  // 只用于展示“如果不被引爆/打断，这批灼痕理论上的总伤害”。
  let total = 0;
  let current = stacks;
  while (current > 0) {
    total += current;
    current = Math.floor(current / 2);
  }
  return total;
}

export function runSummary(state) {
  return {
    won: state.phase === "runWon",
    encounterReached: state.encounterIndex + 1,
    hp: state.player.hp,
    turns: state.metrics.turns,
    cardsPlayed: state.metrics.cardsPlayed,
    energySpent: state.metrics.energySpent,
    energyGained: state.metrics.energyGained,
    damageDealt: state.metrics.damageDealt,
    cardDamage: state.metrics.cardDamage,
    burnTickDamage: state.metrics.burnTickDamage,
    burnDetonateDamage: state.metrics.burnDetonateDamage,
    burnDamage: state.metrics.burnTickDamage + state.metrics.burnDetonateDamage,
    blockGained: state.metrics.blockGained,
    damageBlocked: state.metrics.damageBlocked,
    damageTaken: state.metrics.damageTaken,
    selfDamage: state.metrics.selfDamage,
    burnApplied: state.metrics.burnApplied,
    healed: state.metrics.healed,
  };
}

export { CARDS, CONFIG, ENCOUNTERS, REWARD_POOL };
