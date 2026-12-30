import test from "node:test";
import assert from "node:assert/strict";

import { CARDS, CONFIG, ENCOUNTERS, STARTER_DECK } from "../src/content.js";
import {
  beginBattle,
  burnProjection,
  canPlay,
  chooseReward,
  drawCards,
  endTurn,
  getIntent,
  playCard,
  startRun,
} from "../src/engine.js";
import { simulateBatch, simulateRun } from "../src/simulator.js";

test("起始状态：10 张牌、5 张手牌、3 点能量、60 生命", () => {
  const s = startRun(12345);
  assert.equal(s.deck.length, STARTER_DECK.length);
  assert.equal(s.deck.length, 10);
  assert.equal(s.hand.length, 5);
  assert.equal(s.drawPile.length, 5);
  assert.equal(s.player.hp, CONFIG.maxHp);
  assert.equal(s.player.energy, CONFIG.maxEnergy);
  assert.equal(s.enemy.hp, ENCOUNTERS[0].maxHp);
  assert.equal(s.metrics.turns, 1);
});

test("同一种子完全可复现", () => {
  const a = startRun(777);
  const b = startRun(777);
  assert.deepEqual(a.hand, b.hand);
  assert.deepEqual(a.drawPile, b.drawPile);
  assert.equal(simulateRun(42).hp, simulateRun(42).hp);
  assert.deepEqual(simulateRun(42).deck, simulateRun(42).deck);
});

test("打出薪火：消耗 1 能量，造成 6 伤害，牌进弃牌堆", () => {
  const s = startRun(1);
  s.hand = [{ uid: 900, id: "strike" }];
  s.player.energy = 3;
  s.enemy.hp = ENCOUNTERS[0].maxHp;
  const before = s.metrics.cardDamage;
  playCard(s, 900);
  assert.equal(s.player.energy, 2);
  assert.equal(s.enemy.hp, ENCOUNTERS[0].maxHp - 6);
  assert.equal(s.metrics.cardDamage - before, 6);
  assert.equal(s.discard.at(-1).uid, 900);
});

test("灰盾：获得 5 护盾，完全吸收 5 点以下伤害；下回合开始护盾清零", () => {
  const s = startRun(2);
  s.hand = [{ uid: 901, id: "guard" }];
  s.enemy.intentIndex = 0; // 蜡翼仆：6 点
  playCard(s, 901);
  assert.equal(s.player.block, 5);
  endTurn(s);
  assert.equal(s.metrics.damageBlocked, 5);
  assert.equal(s.metrics.damageTaken, 1);
  assert.equal(s.player.hp, CONFIG.maxHp - 1);
  assert.equal(s.player.block, 0);
  assert.equal(s.enemy.intentIndex, 1);
  assert.equal(getIntent(s), 8);
});

test("灼痕结算：先结算层数伤害再向下减半，随后敌人才攻击", () => {
  const s = startRun(3);
  s.hand = [];
  s.enemy.hp = 30;
  s.enemy.burn = 4;
  const hpBefore = s.player.hp;
  endTurn(s);
  assert.equal(s.enemy.hp, 26); // 灼痕 4
  assert.equal(s.enemy.burn, 2);
  assert.equal(s.metrics.burnTickDamage, 4);
  assert.equal(s.player.hp, hpBefore - 6); // 蜡翼仆第一动
  assert.equal(s.turn, 2);
  assert.equal(s.hand.length, 5);
});

test("灼痕击杀会让敌人的本次攻击失效", () => {
  const s = startRun(4);
  s.hand = [];
  s.enemy.hp = 4;
  s.enemy.burn = 4;
  const hpBefore = s.player.hp;
  endTurn(s);
  assert.equal(s.phase, "reward");
  assert.equal(s.enemy.hp, 0);
  assert.equal(s.player.hp, hpBefore);
  assert.equal(s.metrics.damageTaken, 0);
});

test("抽牌堆耗尽会洗回弃牌堆，且结算中的牌不会抽回自己", () => {
  const s = startRun(5);
  s.drawPile = [];
  s.hand = [];
  s.discard = [
    { uid: 1001, id: "strike" },
    { uid: 1002, id: "guard" },
  ];
  drawCards(s, 2);
  assert.equal(s.hand.length, 2);
  assert.equal(s.discard.length, 0);

  const t = startRun(6);
  t.drawPile = [];
  t.discard = [];
  t.hand = [{ uid: 2001, id: "flip" }];
  t.player.energy = 3;
  playCard(t, 2001); // 翻页抽 2，但此时牌堆与弃牌堆都没有别的牌
  assert.equal(t.hand.length, 0);
  assert.equal(t.discard.at(-1).uid, 2001);
  assert.equal(t.metrics.cardsPlayed, 1);
});

test("灼痕理论总伤：4 层为 7，8 层为 15", () => {
  assert.equal(burnProjection(4), 7);
  assert.equal(burnProjection(8), 15);
  assert.equal(burnProjection(0), 0);
});

test("爆燃：造成层数 ×2 的伤害并清空灼痕", () => {
  const s = startRun(7);
  s.hand = [{ uid: 3001, id: "detonate" }];
  s.player.energy = 3;
  s.enemy.hp = 40;
  s.enemy.burn = 8;
  playCard(s, 3001);
  assert.equal(s.enemy.hp, 24);
  assert.equal(s.enemy.burn, 0);
  assert.equal(s.metrics.burnDetonateDamage, 16);
  assert.equal(s.player.energy, 2);
});

test("鼓风：灼痕层数翻倍；炽羽只在有灼痕时追加伤害", () => {
  const s = startRun(8);
  s.hand = [
    { uid: 4001, id: "bellows" },
    { uid: 4002, id: "fieryPlume" },
  ];
  s.player.energy = 3;
  s.enemy.hp = 50;
  s.enemy.burn = 3;
  playCard(s, 4001);
  assert.equal(s.enemy.burn, 6);
  playCard(s, 4002);
  assert.equal(s.enemy.hp, 42); // 5 + 3

  const t = startRun(9);
  t.hand = [{ uid: 4003, id: "fieryPlume" }];
  t.player.energy = 3;
  t.enemy.hp = 50;
  t.enemy.burn = 0;
  playCard(t, 4003);
  assert.equal(t.enemy.hp, 45);
});

test("借火：+1 能量并失去 3 生命", () => {
  const s = startRun(10);
  s.hand = [{ uid: 5001, id: "borrowFire" }];
  s.player.energy = 3;
  s.player.hp = 60;
  playCard(s, 5001);
  assert.equal(s.player.energy, 4);
  assert.equal(s.player.hp, 57);
  assert.equal(s.metrics.selfDamage, 3);
});

test("奖励流程：战后回血、补牌、进入下一场；最终击败进入 runWon", () => {
  const s = startRun(11);
  s.player.hp = 40;
  s.hand = [{ uid: 6001, id: "strike" }];
  s.player.energy = 3;
  s.enemy.hp = 5;
  playCard(s, 6001);
  assert.equal(s.phase, "reward");
  assert.equal(s.rewards.length, 3);
  assert.equal(new Set(s.rewards).size, 3);
  const picked = s.rewards[0];
  chooseReward(s, 0);
  assert.equal(s.deck.length, 11);
  assert.equal(s.deck.at(-1), picked);
  assert.equal(s.player.hp, 46);
  assert.equal(s.encounterIndex, 1);
  assert.equal(s.enemy.maxHp, ENCOUNTERS[1].maxHp);

  const boss = startRun(12);
  boss.encounterIndex = ENCOUNTERS.length - 1;
  beginBattle(boss);
  boss.hand = [{ uid: 6500, id: "strike" }];
  boss.player.energy = 3;
  boss.enemy.hp = 1;
  playCard(boss, 6500);
  assert.equal(boss.phase, "runWon");
  assert.equal(boss.rewards.length, 0);
});

test("整局模拟：同种子确定性，输出统计在合理区间", () => {
  const a = simulateBatch({ runs: 12, seedStart: 100 });
  const b = simulateBatch({ runs: 12, seedStart: 100 });
  assert.deepEqual(a, b);
  assert.equal(a.runs, 12);
  assert.ok(a.winRate >= 0 && a.winRate <= 100);
  assert.equal(a.clearRates.length, 3);
  assert.ok(a.dmgPerEnergy > 0);
  assert.ok(a.avgTurnsOnWins >= 3);
});

test("卡牌表完整性：每张牌有描述、费用、类型和效果", () => {
  for (const [id, card] of Object.entries(CARDS)) {
    assert.equal(card.id, id);
    assert.ok(card.name);
    assert.ok(card.text);
    assert.ok(Number.isInteger(card.cost) && card.cost >= 0);
    assert.ok(card.effects.length > 0);
    assert.ok(card.type);
    assert.ok(card.glyph);
  }
});
