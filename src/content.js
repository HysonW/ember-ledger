/**
 * 《余烬账簿》数据表
 *
 * 这是整个原型唯一的数值来源：卡牌、敌人、意图和基础规则都集中在这里，
 * 便于后续做数值迭代与回归测试。
 *
 * 所有卡牌名称、规则、文案和编号均为本项目原创；没有使用任何商业游戏素材。
 */

export const CONFIG = Object.freeze({
  title: "余烬账簿",
  englishTitle: "EMBER LEDGER",
  version: "0.1.0",
  maxHp: 60,
  maxEnergy: 3,
  handSize: 5,
  healBetweenBattles: 6,
  burnName: "灼痕",
});

export const CARD_TYPES = Object.freeze({
  attack: { label: "攻击", color: "#d66a3c" },
  guard: { label: "防护", color: "#3f93a8" },
  burn: { label: "燃烧", color: "#d5a13b" },
  skill: { label: "技艺", color: "#8375c2" },
  economy: { label: "权衡", color: "#b1854e" },
});

/**
 * effects 支持：
 * damage, damageIfBurning, block, burn, draw, gainEnergy, loseHp,
 * detonate, doubleBurn。
 */
export const CARDS = Object.freeze({
  strike: {
    id: "strike",
    name: "薪火",
    cost: 1,
    type: "attack",
    glyph: "薪",
    starter: true,
    text: "造成 6 点伤害。",
    effects: [{ kind: "damage", value: 6 }],
  },
  guard: {
    id: "guard",
    name: "灰盾",
    cost: 1,
    type: "guard",
    glyph: "盾",
    starter: true,
    text: "获得 5 点护盾。",
    effects: [{ kind: "block", value: 5 }],
  },
  kindle: {
    id: "kindle",
    name: "引燃",
    cost: 1,
    type: "burn",
    glyph: "引",
    starter: true,
    text: "附加 4 层灼痕。",
    effects: [{ kind: "burn", value: 4 }],
  },
  flip: {
    id: "flip",
    name: "翻页",
    cost: 1,
    type: "skill",
    glyph: "页",
    starter: true,
    text: "抽 2 张牌。",
    effects: [{ kind: "draw", value: 2 }],
  },
  overprint: {
    id: "overprint",
    name: "叠印",
    cost: 1,
    type: "burn",
    glyph: "叠",
    starter: false,
    text: "造成 3 点伤害，附加 2 层灼痕。",
    effects: [
      { kind: "damage", value: 3 },
      { kind: "burn", value: 2 },
    ],
    draftScore: 9.0,
  },
  afterflame: {
    id: "afterflame",
    name: "余火",
    cost: 1,
    type: "burn",
    glyph: "余",
    starter: false,
    text: "附加 3 层灼痕，抽 1 张牌。",
    effects: [
      { kind: "burn", value: 3 },
      { kind: "draw", value: 1 },
    ],
    draftScore: 9.4,
  },
  bellows: {
    id: "bellows",
    name: "鼓风",
    cost: 1,
    type: "burn",
    glyph: "风",
    starter: false,
    text: "使敌人的灼痕层数翻倍。",
    effects: [{ kind: "doubleBurn" }],
    draftScore: 8.1,
  },
  detonate: {
    id: "detonate",
    name: "爆燃",
    cost: 1,
    type: "burn",
    glyph: "爆",
    starter: false,
    text: "造成当前灼痕层数 ×2 的伤害，然后清除灼痕。",
    effects: [{ kind: "detonate", multiplier: 2 }],
    draftScore: 9.8,
  },
  fieryPlume: {
    id: "fieryPlume",
    name: "炽羽",
    cost: 1,
    type: "attack",
    glyph: "羽",
    starter: false,
    text: "造成 5 点伤害；若敌人有灼痕，再造成 3 点伤害。",
    effects: [
      { kind: "damage", value: 5 },
      { kind: "damageIfBurning", value: 3 },
    ],
    draftScore: 7.6,
  },
  vigil: {
    id: "vigil",
    name: "守夜",
    cost: 1,
    type: "guard",
    glyph: "夜",
    starter: false,
    text: "获得 7 点护盾，抽 1 张牌。",
    effects: [
      { kind: "block", value: 7 },
      { kind: "draw", value: 1 },
    ],
    draftScore: 7.2,
  },
  ironLedger: {
    id: "ironLedger",
    name: "铁账",
    cost: 2,
    type: "guard",
    glyph: "铁",
    starter: false,
    text: "获得 14 点护盾。",
    effects: [{ kind: "block", value: 14 }],
    draftScore: 5.5,
  },
  moltenStrike: {
    id: "moltenStrike",
    name: "熔金斩",
    cost: 2,
    type: "attack",
    glyph: "熔",
    starter: false,
    text: "造成 15 点伤害。",
    effects: [{ kind: "damage", value: 15 }],
    draftScore: 6.5,
  },
  volley: {
    id: "volley",
    name: "连珠",
    cost: 0,
    type: "attack",
    glyph: "珠",
    starter: false,
    text: "造成 3 点伤害。",
    effects: [{ kind: "damage", value: 3 }],
    draftScore: 7.4,
  },
  borrowFire: {
    id: "borrowFire",
    name: "借火",
    cost: 0,
    type: "economy",
    glyph: "借",
    starter: false,
    text: "获得 1 点能量，失去 3 点生命。",
    effects: [
      { kind: "gainEnergy", value: 1 },
      { kind: "loseHp", value: 3 },
    ],
    draftScore: 4.8,
  },
});

export const STARTER_DECK = Object.freeze([
  "strike",
  "strike",
  "strike",
  "strike",
  "guard",
  "guard",
  "guard",
  "kindle",
  "kindle",
  "flip",
]);

export const REWARD_POOL = Object.freeze([
  "overprint",
  "afterflame",
  "bellows",
  "detonate",
  "fieryPlume",
  "vigil",
  "ironLedger",
  "moltenStrike",
  "volley",
  "borrowFire",
]);

/**
 * 敌人意图是固定循环，且在玩家回合全程可见。
 * 这样可以把“概率抽牌”与“确定性承伤预测”分开，方便做数值教学与复盘。
 */
export const ENCOUNTERS = Object.freeze([
  {
    id: "waxwing",
    name: "蜡翼仆",
    subtitle: "初账 · 试探",
    maxHp: 34,
    pattern: [6, 8, 7],
    intro: "第一笔账：先学会在挨打之前，把盾举起来。",
    accent: "#d8a14a",
  },
  {
    id: "bronze",
    name: "铜芯偶",
    subtitle: "中账 · 加压",
    maxHp: 52,
    pattern: [10, 7, 13],
    intro: "第二笔账：敌人的出手有规律，盾要花在刀口上。",
    accent: "#cc7e55",
  },
  {
    id: "warden",
    name: "炉心守吏",
    subtitle: "终账 · 燃尽",
    maxHp: 80,
    pattern: [13, 10, 17, 11, 21],
    intro: "最后一笔账：每一点能量，都要知道自己买到了什么。",
    accent: "#e35f48",
  },
]);

export function getCard(id) {
  const card = CARDS[id];
  if (!card) throw new Error(`未知卡牌：${id}`);
  return card;
}
