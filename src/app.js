import { CARDS, CARD_TYPES, CONFIG, ENCOUNTERS, getCard } from "./content.js";
import {
  burnProjection,
  canPlay,
  chooseReward,
  endTurn,
  getEncounter,
  getIntent,
  playCard,
  runSummary,
  startRun,
} from "./engine.js";
import { SNAPSHOT } from "./snapshot.js";

const app = document.getElementById("app");
const VALID_VIEWS = ["play", "lab", "design"];
const params = new URLSearchParams(location.search);
const fixedSeed = params.has("seed") ? Number(params.get("seed")) >>> 0 : null;
let fixedSeedOffset = 0;
let requestSeq = 0;
let simWorker = null;
const pendingSimulations = new Map();

function nextSeed() {
  if (fixedSeed !== null) {
    const seed = (fixedSeed + fixedSeedOffset) >>> 0;
    fixedSeedOffset += 1;
    return seed;
  }
  if (globalThis.crypto?.getRandomValues) {
    const bucket = new Uint32Array(1);
    crypto.getRandomValues(bucket);
    return bucket[0];
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function viewFromHash() {
  const candidate = location.hash.replace(/^#\/?/, "");
  return VALID_VIEWS.includes(candidate) ? candidate : "play";
}

const ui = {
  view: viewFromHash(),
  game: startRun(nextSeed()),
  overlay: null, // rules | deck | null
  sandbox: {
    hp: 100,
    atk: 100,
    heal: 0,
    running: false,
    error: null,
    result: null,
  },
};

const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const fixed1 = (value) => Number(value).toFixed(1);
const signed1 = (value, suffix = "") => {
  const number = Number(value);
  return `${number > 0 ? "+" : ""}${number.toFixed(1)}${suffix}`;
};

/* -------------------------------------------------------------------------- */
/* Top bar, footer, cards                                                     */
/* -------------------------------------------------------------------------- */

function renderTopbar() {
  const tabs = [
    ["play", "牌局"],
    ["lab", "数衡台"],
    ["design", "设计手记"],
  ];
  return `
    <header class="topbar">
      <div class="topbar__inner">
        <div class="brand" aria-label="余烬账簿 Ember Ledger">
          <div class="brand__mark" aria-hidden="true">烬</div>
          <div>
            <div class="brand__title">余烬账簿</div>
            <div class="brand__sub">EMBER LEDGER · 数值卡牌原型</div>
          </div>
        </div>
        <nav class="tabs" aria-label="主要视图">
          ${tabs
            .map(
              ([id, label]) => `
                <button type="button" class="tab${ui.view === id ? " is-active" : ""}" data-action="switch-view" data-view="${id}" aria-current="${ui.view === id ? "page" : "false"}">${label}</button>`
            )
            .join("")}
        </nav>
        <div class="topbar__meta">
          <span class="topbar__badge">原创原型 · 无第三方素材</span>
          <button type="button" class="btn btn--quiet" data-action="show-rules">规则速查</button>
        </div>
      </div>
    </header>`;
}

function renderFooter() {
  return `
    <footer class="site-footer">
      <span>© 2026 王凯<span class="site-footer__dot">·</span>原创规则、界面与数值 Demo</span>
      <span>同一套规则引擎驱动牌局与模拟<span class="site-footer__dot">·</span>MIT License</span>
    </footer>`;
}

function cardFoot(card) {
  switch (card.id) {
    case "strike":
      return "6.0 伤害 / 能量";
    case "guard":
      return "5.0 护盾 / 能量";
    case "kindle":
      return `灼痕潜在 ${burnProjection(4)} 伤`;
    case "flip":
      return "过牌 2";
    case "overprint":
      return `潜在 ${3 + burnProjection(2)} 伤`;
    case "afterflame":
      return `灼痕潜在 ${burnProjection(3)} + 过牌 1`;
    case "bellows":
      return "B → 2B";
    case "detonate":
      return "B 层 → 2B 直伤";
    case "fieryPlume":
      return "有灼痕时 8 伤";
    case "vigil":
      return "7 盾 + 过牌 1";
    case "ironLedger":
      return "7.0 护盾 / 能量";
    case "moltenStrike":
      return "7.5 伤害 / 能量";
    case "volley":
      return "0 费 · 3 伤";
    case "borrowFire":
      return "+1 能量 · −3 生命";
    default:
      return "";
  }
}

function cardInner(card) {
  const type = CARD_TYPES[card.type];
  return `
    <span class="card__cost" aria-hidden="true">${card.cost}</span>
    <span class="card__type">${type.label}</span>
    <span class="card__art" aria-hidden="true"><span class="card__glyph">${card.glyph}</span></span>
    <span class="card__name">${card.name}</span>
    <span class="card__text">${card.text}</span>
    <span class="card__foot">${cardFoot(card)}</span>`;
}

function renderCardButton(instance, index, fan) {
  const card = getCard(instance.id);
  const type = CARD_TYPES[card.type];
  const playable = canPlay(ui.game, instance.uid);
  return `
    <button
      type="button"
      class="card"
      style="--type-accent:${type.color};--fan:${fan.toFixed(1)}deg"
      data-action="play-card"
      data-uid="${instance.uid}"
      ${playable ? "" : 'disabled aria-disabled="true"'}
      aria-label="${esc(card.name)}，费用 ${card.cost}，${esc(card.text)}"
    >${cardInner(card)}</button>`;
}

/* -------------------------------------------------------------------------- */
/* Play view                                                                  */
/* -------------------------------------------------------------------------- */

function clearedCount() {
  if (ui.game.phase === "runWon") return ENCOUNTERS.length;
  if (ui.game.phase === "reward") return ui.game.encounterIndex + 1;
  return ui.game.encounterIndex;
}

function renderEncounterTrack() {
  const state = ui.game;
  const cleared = clearedCount();
  const current = state.encounterIndex;
  const stageHtml = ENCOUNTERS.map((enc, index) => {
    const isCleared = index < cleared;
    const isActive = index === current && state.phase === "battle";
    const isFailed = index === current && state.phase === "runLost";
    let label = "未开启";
    if (isCleared) label = "已结清";
    if (isActive) label = "进行中";
    if (isFailed) label = "未结清";
    const classes = ["stage"];
    if (isCleared) classes.push("is-cleared");
    if (isActive) classes.push("is-active");
    if (isFailed) classes.push("is-failed");
    return `
      <div class="${classes.join(" ")}">
        <span class="stage__index">${isCleared ? "✓" : String(index + 1).padStart(2, "0")}</span>
        <span class="stage__copy">
          <span class="stage__name">${enc.name}</span>
          <span class="stage__state">${label}</span>
        </span>
      </div>`;
  });
  const withSeparators = stageHtml
    .map((html, index) => {
      if (index === stageHtml.length - 1) return html;
      return `${html}<span class="stage-sep" aria-hidden="true"></span>`;
    })
    .join("");
  return `
    <div class="encounter-track">
      <div class="stages" aria-label="三账进度">${withSeparators}</div>
      <div class="track-meta">
        <span class="meta-pill">回合 <b>${state.metrics.turns}</b></span>
        <span class="meta-pill">牌组 <b>${state.deck.length}</b></span>
        <button type="button" class="btn btn--quiet" data-action="restart">重开本局</button>
      </div>
    </div>`;
}

function renderEnemyPanel() {
  const state = ui.game;
  const enc = getEncounter(state);
  const intent = getIntent(state);
  const hpPct = Math.max(0, Math.min(100, (state.enemy.hp / state.enemy.maxHp) * 100));
  const burn = state.enemy.burn;
  return `
    <article class="panel enemy-panel" style="--accent:${enc.accent}">
      <div class="enemy-visual" aria-hidden="true">
        <div class="enemy-orb">
          <i class="spark"></i><i class="spark"></i><i class="spark"></i>
          <i class="spark"></i><i class="spark"></i>
          <span class="enemy-glyph">${enc.name[0]}</span>
        </div>
      </div>
      <div class="enemy-copy">
        <div class="enemy-subtitle">${enc.subtitle}</div>
        <h1 class="enemy-name">${enc.name}</h1>
        <p class="enemy-intro">${enc.intro}</p>
        <div class="enemy-hp-line">
          <span>敌方生命</span>
          <strong>${state.enemy.hp}<small> / ${state.enemy.maxHp}</small></strong>
        </div>
        <div class="meter" aria-hidden="true"><span class="meter__fill" style="width:${hpPct}%"></span></div>
        <div class="enemy-stats">
          <span class="stat-pill stat-pill--danger">下一手攻击 <b>${intent}</b></span>
          <span class="stat-pill stat-pill--burn">灼痕 <b>${burn}</b> 层</span>
        </div>
      </div>
    </article>`;
}

function renderLedgerPanel() {
  const state = ui.game;
  const intent = getIntent(state);
  const hp = state.player.hp;
  const maxHp = state.player.maxHp;
  const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  const energy = state.player.energy;
  const maxEnergy = state.player.maxEnergy;
  const pipCount = Math.max(maxEnergy, energy);
  const pips = Array.from(
    { length: pipCount },
    (_, index) => `<span class="pip${index < energy ? " is-full" : ""}"></span>`
  ).join("");
  const burn = state.enemy.burn;
  const burnWillKill = burn > 0 && burn >= state.enemy.hp;
  const projectedTaken = burnWillKill ? 0 : Math.max(0, intent - state.player.block);
  const burnMeta = burnWillKill
    ? "足以击杀<br>本次攻击将失效"
    : burn > 0
      ? `理论总伤 <b>${burnProjection(burn)}</b><br>先结算 ${burn} 伤，再减半`
      : "尚未挂上灼痕<br>先挂灼痕，再用鼓风 / 爆燃放大";
  return `
    <aside class="panel ledger-panel" aria-label="本回合数值账簿">
      <div class="ledger-head"><span>本回合账簿</span><span class="ledger-turn">TURN ${String(state.turn).padStart(2, "0")}</span></div>
      <div class="player-strip">
        <div class="player-sigil" aria-hidden="true">记</div>
        <div class="player-info">
          <div class="player-row">
            <span>记账人 · 剩余生命</span>
            <span class="player-hp"><strong>${hp}</strong><small> / ${maxHp}</small></span>
          </div>
          <div class="meter meter--hp" aria-hidden="true"><span class="meter__fill" style="width:${hpPct}%"></span></div>
        </div>
      </div>
      <div class="energy-row">
        <span>可用能量 <b>${energy}</b> / ${maxEnergy}</span>
        <div class="energy-pips" aria-label="剩余能量 ${energy}">${pips}</div>
      </div>
      <div class="calc-grid">
        <div class="calc-box"><span>来袭伤害</span><b>${intent}</b></div>
        <div class="calc-box"><span>当前护盾</span><b>${state.player.block}</b></div>
        <div class="calc-box ${projectedTaken > 0 ? "calc-box--bad" : "calc-box--good"}"><span>结束回合承伤</span><b>${projectedTaken}</b></div>
      </div>
      <div class="burn-box">
        <div class="burn-box__main"><span class="burn-box__num">${burn}</span><span class="burn-box__unit">层灼痕</span></div>
        <div class="burn-box__meta">${burnMeta}</div>
      </div>
      <p class="ledger-tip"><strong>结算顺序：</strong>敌方回合开始先结算灼痕，再执行攻击；若灼痕击杀，本次攻击不会发生。</p>
    </aside>`;
}

function renderHandSection() {
  const state = ui.game;
  const count = state.hand.length;
  const cards = state.hand
    .map((instance, index) => {
      const fan = count > 1 ? (index - (count - 1) / 2) * 1.35 : 0;
      return renderCardButton(instance, index, fan);
    })
    .join("");
  const anyPlayable = state.hand.some((c) => canPlay(state, c.uid));
  const handContent = count
    ? cards
    : `<div class="hand-empty">手牌已经打空。结束回合，等待下一巡……</div>`;
  const note = !count
    ? "手牌已空，结束回合等待下一巡。"
    : !anyPlayable
      ? "当前能量不足以打出任何手牌，结束回合等待下一巡。"
      : `当前能量 <strong>${state.player.energy}</strong> 点 · 未使用的手牌会在回合结束时弃掉`;
  return `
    <section class="hand-area" aria-label="手牌与回合操作">
      <div class="hand-header">
        <div class="hand-heading">
          <h2>手牌</h2>
          <span class="hand-hint">点击出牌 · 数字键 1–5 / E · 手机左右滑动选牌</span>
        </div>
        <div class="pile-stats">
          <span>抽牌堆 <b>${state.drawPile.length}</b></span>
          <span>弃牌堆 <b>${state.discard.length}</b></span>
          <button type="button" class="btn btn--quiet" data-action="show-deck">查看牌组 · ${state.deck.length}</button>
        </div>
      </div>
      <div class="hand" role="group" aria-label="当前手牌">${handContent}</div>
      <div class="action-row">
        <span class="action-note">${note}</span>
        <button type="button" class="btn btn--primary btn--end" data-action="end-turn">结束回合 <kbd>E</kbd></button>
      </div>
    </section>`;
}

function renderPlay() {
  return `
    <section class="view view--play" aria-label="牌局">
      ${renderEncounterTrack()}
      <div class="arena-grid">
        ${renderEnemyPanel()}
        ${renderLedgerPanel()}
      </div>
      ${renderHandSection()}
    </section>`;
}

/* -------------------------------------------------------------------------- */
/* Overlays                                                                   */
/* -------------------------------------------------------------------------- */

function renderRulesOverlay() {
  return `
    <div class="overlay" data-dismissible="true">
      <section class="modal modal--rules" role="dialog" aria-modal="true" aria-labelledby="rules-title">
        <button type="button" class="modal__close" data-action="close-overlay" aria-label="关闭规则">×</button>
        <div class="modal__eyebrow">HOW TO PLAY</div>
        <h2 id="rules-title">规则速查</h2>
        <ul class="rules-list">
          <li><strong>目标：</strong>依次击破「蜡翼仆 → 铜芯偶 → 炉心守吏」。每场胜利后恢复生命，并从三张奖励牌中选择一张加入牌组。</li>
          <li><strong>每回合：</strong>抽 5 张牌，获得 3 点能量。能量不会留到下回合，未打出的手牌会在结束回合时进入弃牌堆。</li>
          <li><strong>护盾：</strong>抵消等量敌方伤害，从本回合开始持续到你下一个回合开始，不能跨回合囤积。</li>
          <li><strong>灼痕：</strong>敌方回合开始时先结算，造成等同层数的伤害，然后层数向下减半。若灼痕击杀敌人，敌人的本次攻击不会发生。</li>
          <li><strong>关键牌：</strong>「鼓风」让灼痕层数翻倍；「爆燃」把当前灼痕 ×2 兑现为立即伤害；「借火」用 3 点生命换 1 点能量。</li>
          <li><strong>抽牌：</strong>抽牌堆耗尽时，弃牌堆会洗回抽牌堆。手牌上限不设额外限制。</li>
        </ul>
        <p class="modal__footnote" style="margin-top:16px">卡面、右侧账簿和模拟器使用同一套规则引擎。</p>
      </section>
    </div>`;
}

function renderDeckOverlay() {
  const counts = new Map();
  for (const id of ui.game.deck) counts.set(id, (counts.get(id) || 0) + 1);
  const chips = [...counts.entries()]
    .map(([id, count]) => {
      const card = CARDS[id];
      return `<span class="deck-chip" title="${esc(card.text)}"><span>${card.name}</span><b>×${count}</b></span>`;
    })
    .join("");
  return `
    <div class="overlay" data-dismissible="true">
      <section class="modal modal--deck" role="dialog" aria-modal="true" aria-labelledby="deck-title">
        <button type="button" class="modal__close" data-action="close-overlay" aria-label="关闭牌组">×</button>
        <div class="modal__eyebrow">CURRENT DECK</div>
        <h2 id="deck-title">当前牌组 · ${ui.game.deck.length} 张</h2>
        <p class="deck-summary">初始牌组 10 张：4 张「薪火」、3 张「灰盾」、2 张「引燃」、1 张「翻页」。之后每结清一笔账，可从奖励中选 1 张加入。</p>
        <div class="deck-groups">${chips}</div>
      </section>
    </div>`;
}

function renderRewardOverlay() {
  const state = ui.game;
  const enc = getEncounter(state);
  const healAmount = Math.min(
    Math.max(0, CONFIG.healBetweenBattles + state.modifiers.healBonus),
    state.player.maxHp - state.player.hp
  );
  const choices = state.rewards
    .map((id, index) => {
      const card = CARDS[id];
      const type = CARD_TYPES[card.type];
      return `
        <button type="button" class="reward-choice" data-action="choose-reward" data-index="${index}" aria-label="选择奖励：${esc(card.name)}，${esc(card.text)}">
          <span class="card card--reward" style="--type-accent:${type.color}">${cardInner(card)}</span>
          <span class="reward-choice__hint">选择「${card.name}」</span>
        </button>`;
    })
    .join("");
  return `
    <div class="overlay">
      <section class="modal modal--reward" role="dialog" aria-modal="true" aria-labelledby="reward-title">
        <div class="modal__eyebrow">${enc.subtitle} · 已结清</div>
        <h2 id="reward-title">选一张牌，记入下一笔账。</h2>
        <p class="modal__lead">你击败了「${enc.name}」。三选一加入牌组；进入下一账前恢复 <b>${healAmount}</b> 点生命。当前牌组 ${state.deck.length} 张 → 选择后 ${state.deck.length + 1} 张。</p>
        <div class="reward-grid">${choices}</div>
        <div class="modal__footnote">选择后不可更改。三张牌分别对应不同的资源曲线：<b>把哪一张放进牌组，比单看它有多强更重要。</b></div>
      </section>
    </div>`;
}

function renderVictoryOverlay() {
  const summary = runSummary(ui.game);
  const share = summary.damageDealt
    ? (summary.burnDamage / summary.damageDealt) * 100
    : 0;
  const perEnergy = summary.energySpent ? summary.damageDealt / summary.energySpent : 0;
  return `
    <div class="overlay">
      <section class="modal modal--result" role="dialog" aria-modal="true" aria-labelledby="victory-title">
        <div class="result-head">
          <div class="result-seal" aria-hidden="true">清</div>
          <div>
            <div class="modal__eyebrow">THREE LEDGERS CLEARED</div>
            <h2 id="victory-title">三账已清。</h2>
          </div>
        </div>
        <p class="result-note" style="margin-top:10px">你完成了这一个小型数值原型。下面不是“炫技数据”，而是这一局真正发生过的账目。</p>
        <div class="result-stats">
          <div class="result-stat"><b>${summary.hp}/${CONFIG.maxHp}</b><span>通关剩余生命</span></div>
          <div class="result-stat"><b>${summary.turns}</b><span>总回合</span></div>
          <div class="result-stat"><b>${summary.cardsPlayed}</b><span>打出卡牌</span></div>
          <div class="result-stat"><b>${fixed1(share)}%</b><span>灼痕伤害占比</span></div>
        </div>
        <p class="result-note">累计造成 <b>${summary.damageDealt}</b> 点伤害，每点能量换来 <b>${perEnergy.toFixed(2)}</b> 点伤害；其中灼痕跳伤 ${summary.burnTickDamage}、爆燃 ${summary.burnDetonateDamage}、直接伤害 ${summary.cardDamage}。</p>
        <div class="modal__actions">
          <button type="button" class="btn btn--ghost" data-action="switch-view" data-view="design">看设计手记</button>
          <button type="button" class="btn btn--ghost" data-action="switch-view" data-view="lab">看数衡台</button>
          <button type="button" class="btn btn--primary" data-action="restart">再记一局</button>
        </div>
      </section>
    </div>`;
}

function renderDefeatOverlay() {
  const state = ui.game;
  const summary = runSummary(state);
  const enc = getEncounter(state);
  const share = summary.damageDealt
    ? (summary.burnDamage / summary.damageDealt) * 100
    : 0;
  return `
    <div class="overlay">
      <section class="modal modal--result" role="dialog" aria-modal="true" aria-labelledby="defeat-title">
        <div class="result-head">
          <div class="result-seal result-seal--lost" aria-hidden="true">欠</div>
          <div>
            <div class="modal__eyebrow">LEDGER UNBALANCED</div>
            <h2 id="defeat-title">账目失衡。</h2>
          </div>
        </div>
        <p class="result-note" style="margin-top:10px">你倒在了「${enc.name}」面前，对手还剩 <b>${state.enemy.hp}</b> 点生命。这局已经走过的路也是数据：</p>
        <div class="result-stats">
          <div class="result-stat"><b>${state.encounterIndex}/3</b><span>已结清账目</span></div>
          <div class="result-stat"><b>${summary.turns}</b><span>总回合</span></div>
          <div class="result-stat"><b>${summary.damageDealt}</b><span>累计伤害</span></div>
          <div class="result-stat"><b>${fixed1(share)}%</b><span>灼痕伤害占比</span></div>
        </div>
        <p class="result-note">下一局可以试：让护盾刚好覆盖来袭伤害；先叠灼痕，再用「鼓风」放大、用「爆燃」收尾；奖励选择尽量服务于同一条曲线。</p>
        <div class="modal__actions">
          <button type="button" class="btn btn--ghost" data-action="show-rules">看规则</button>
          <button type="button" class="btn btn--ghost" data-action="switch-view" data-view="lab">看数衡台</button>
          <button type="button" class="btn btn--primary" data-action="restart">重新记账</button>
        </div>
      </section>
    </div>`;
}

function renderOverlay() {
  if (ui.overlay === "rules") return renderRulesOverlay();
  if (ui.overlay === "deck") return renderDeckOverlay();
  if (ui.view !== "play") return "";
  if (ui.game.phase === "reward") return renderRewardOverlay();
  if (ui.game.phase === "runWon") return renderVictoryOverlay();
  if (ui.game.phase === "runLost") return renderDefeatOverlay();
  return "";
}

/* -------------------------------------------------------------------------- */
/* Lab view                                                                   */
/* -------------------------------------------------------------------------- */

function kpi(label, value, unit, note) {
  return `
    <div class="kpi">
      <div class="kpi__label">${label}</div>
      <div class="kpi__value">${value}${unit ? `<small>${unit}</small>` : ""}</div>
      <div class="kpi__note">${note}</div>
    </div>`;
}

function renderLab() {
  const b = SNAPSHOT.baseline;
  const totalDamage = b.avgDamageDealt || 1;
  const directPct = (b.avgCardDamage / totalDamage) * 100;
  const tickPct = (b.avgBurnTickDamage / totalDamage) * 100;
  const detPct = (b.avgBurnDetonateDamage / totalDamage) * 100;
  const energyPerTurn = b.avgEnergySpent / (b.avgTurns || 1);
  const sandbox = ui.sandbox;
  const sbBase = SNAPSHOT.sandboxBaseline;
  const clearBars = b.clearRates
    .map(
      (value, index) => `
        <div class="bar-row">
          <div class="bar-label">${ENCOUNTERS[index].name}<small>${ENCOUNTERS[index].subtitle}</small></div>
          <div class="bar-track"><span class="bar-fill" style="width:${value}%"></span></div>
          <div class="bar-value">${fixed1(value)}%</div>
        </div>`
    )
    .join("");
  const hpBars = b.avgHpAfterEncounter
    .map(
      (value, index) => `
        <div class="bar-row">
          <div class="bar-label">${ENCOUNTERS[index].name}<small>战后平均生命</small></div>
          <div class="bar-track"><span class="bar-fill bar-fill--teal" style="width:${(value / CONFIG.maxHp) * 100}%"></span></div>
          <div class="bar-value">${fixed1(value)} / ${CONFIG.maxHp}</div>
        </div>`
    )
    .join("");

  const resultHtml = renderSandboxResult();
  return `
    <section class="view view--lab" aria-label="数衡台">
      <div class="lab-hero">
        <div>
          <div class="eyebrow">DATA / BALANCE LAB</div>
          <h1>不是“我觉得平衡”，<br />而是让数据说话。</h1>
          <p>《余烬账簿》的牌局和下面这组数字，共用同一套规则引擎。自动策略用同一套启发式打出 <b>${b.runs}</b> 局，观察难度分布、伤害结构与费用利用。每个数字都可以复现——也可以用参数沙盒继续追问。</p>
        </div>
        <div class="lab-policy"><b>自动策略</b> ${b.policy}<br /><b>种子</b> ${b.seedStart} 起连续 ${b.runs} 局</div>
      </div>

      <div class="kpi-grid">
        ${kpi("自动策略通关率", fixed1(b.winRate), "%", `${b.runs} 局中 ${b.wins} 局通关 · 目标区间 70–80%`)}
        ${kpi("平均通关回合", fixed1(b.avgTurnsOnWins), "回合", "仅统计通关局 · 三场连续战斗")}
        ${kpi("通关时平均生命", fixed1(b.avgHpOnWins) + " / " + CONFIG.maxHp, "", "上限 60 · 平均已经不能再失误太多")}
        ${kpi("灼痕伤害占比", fixed1(b.burnShare), "%", "灼痕跳伤 + 爆燃，占总伤害比例")}
      </div>

      <div class="lab-grid">
        <article class="chart-card">
          <div class="chart-head"><h2>难度梯度 · 击破率</h2><span>全部 ${b.runs} 局的逐关通过比例</span></div>
          <div class="bar-rows">${clearBars}</div>
          <p class="insight"><strong>压力后置：</strong>自动策略下前两关稳定通过，终局击破率降到 ${fixed1(b.winRate)}%。短 Demo 把学习成本放在前面，把真正的构筑检验留给最后一位守门人。</p>
        </article>

        <article class="chart-card">
          <div class="chart-head"><h2>生命曲线 · 战后余量</h2><span>平均值 · 满血 ${CONFIG.maxHp}</span></div>
          <div class="bar-rows">${hpBars}</div>
          <p class="insight"><strong>血量就是容错：</strong>通关局平均只剩 <strong>${fixed1(b.avgHpOnWins)}</strong> 点生命。护盾和回复不是“附带功能”，而是能否走完终局的一部分。</p>
        </article>

        <article class="chart-card chart-card--wide">
          <div class="chart-head"><h2>伤害构成 · 灼痕是不是摆设？</h2><span>每局平均伤害 ${fixed1(b.avgDamageDealt)}</span></div>
          <div class="stack" aria-label="直接伤害 ${fixed1(directPct)}%，灼痕跳伤 ${fixed1(tickPct)}%，爆燃 ${fixed1(detPct)}%">
            <span class="stack__seg stack__seg--direct" style="width:${directPct}%"></span>
            <span class="stack__seg stack__seg--tick" style="width:${tickPct}%"></span>
            <span class="stack__seg stack__seg--det" style="width:${detPct}%"></span>
          </div>
          <div class="legend">
            <span><i style="background:#d8784e"></i>直接伤害 <b>${fixed1(b.avgCardDamage)}</b>（${fixed1(directPct)}%）</span>
            <span><i style="background:#e2b65f"></i>灼痕跳伤 <b>${fixed1(b.avgBurnTickDamage)}</b>（${fixed1(tickPct)}%）</span>
            <span><i style="background:#df7658"></i>爆燃 <b>${fixed1(b.avgBurnDetonateDamage)}</b>（${fixed1(detPct)}%）</span>
          </div>
          <div class="efficiency-grid">
            <div class="efficiency-item"><b>${energyPerTurn.toFixed(2)} / ${CONFIG.maxEnergy}</b><span>平均每回合耗能</span></div>
            <div class="efficiency-item"><b>${b.dmgPerEnergy.toFixed(2)}</b><span>每点能量造成伤害</span></div>
            <div class="efficiency-item"><b>${fixed1(b.avgCardsPlayed)}</b><span>每局平均出牌数</span></div>
            <div class="efficiency-item"><b>${fixed1(b.avgDamageBlocked)}</b><span>每局平均有效护盾</span></div>
            <div class="efficiency-item"><b>${fixed1(b.avgDamageTaken)}</b><span>每局平均实际承伤</span></div>
            <div class="efficiency-item"><b>${fixed1(b.avgBurnApplied)}</b><span>每局平均施加灼痕层数</span></div>
          </div>
          <p class="insight"><strong>双引擎成立：</strong>灼痕体系贡献 ${fixed1(b.burnShare)}% 的伤害，直接伤害仍占 ${fixed1(directPct)}%。保留两条输出路径，而不是让某一张牌或某一种伤害独大。</p>
        </article>

        <article class="chart-card chart-card--wide">
          <div class="chart-head"><h2>参数沙盒 · 改一个数，会发生什么？</h2><span>探索性模拟 · 同一批种子对比</span></div>
          <div class="sandbox-controls">
            <label class="control">
              <span class="control__top"><span>敌方生命倍率</span><output data-output="hp">${sandbox.hp}%</output></span>
              <input type="range" min="90" max="115" step="5" value="${sandbox.hp}" data-sandbox="hp" ${sandbox.running ? "disabled" : ""} aria-label="敌方生命倍率" />
              <p class="control__hint">把所有敌人的最大生命乘以该比例，四舍五入。</p>
            </label>
            <label class="control">
              <span class="control__top"><span>敌方攻击倍率</span><output data-output="atk">${sandbox.atk}%</output></span>
              <input type="range" min="90" max="115" step="5" value="${sandbox.atk}" data-sandbox="atk" ${sandbox.running ? "disabled" : ""} aria-label="敌方攻击倍率" />
              <p class="control__hint">缩放所有意图伤害；用于观察生存压力是否过线。</p>
            </label>
            <label class="control">
              <span class="control__top"><span>战后回复</span><output data-output="heal">${CONFIG.healBetweenBattles + sandbox.heal} 点</output></span>
              <input type="range" min="-2" max="4" step="2" value="${sandbox.heal}" data-sandbox="heal" ${sandbox.running ? "disabled" : ""} aria-label="战后回复" />
              <p class="control__hint">每场胜利后回复的生命。标准值为 ${CONFIG.healBetweenBattles}。</p>
            </label>
          </div>
          <div class="sandbox-actions">
            <button type="button" class="btn btn--primary" data-action="sandbox-run" ${sandbox.running ? "disabled" : ""}>${sandbox.running ? "模拟中…" : `运行 ${SNAPSHOT.sandboxRuns} 局情景模拟`}</button>
            <button type="button" class="btn btn--ghost" data-action="sandbox-reset" ${sandbox.running ? "disabled" : ""}>恢复基线</button>
            <span class="control__hint">基线对照：${SNAPSHOT.sandboxRuns} 局，通关率 ${fixed1(sbBase.winRate)}%</span>
          </div>
          <p class="sandbox-note">为了公平比较，基线和情景都使用同一批 ${SNAPSHOT.sandboxRuns} 个种子。沙盒只改模拟参数，不会改动上面的牌局。样本量有限，结果用于看方向，不构成统计保证。</p>
          <div class="sandbox-result" id="sandbox-result">${resultHtml}</div>
        </article>

        <article class="chart-card chart-card--wide">
          <div class="chart-head"><h2>怎么读这组数</h2><span>设计判断，而不是“数据装饰”</span></div>
          <ul class="insights-list">
            <li><strong>难度：</strong>自动策略通关率 ${fixed1(b.winRate)}%，通关局平均只剩 ${fixed1(b.avgHpOnWins)} 点生命。终局有压力，但没有把前两关做成劝退墙。</li>
            <li><strong>结构：</strong>灼痕贡献 ${fixed1(b.burnShare)}% 的伤害，直接伤害占 ${fixed1(directPct)}%。灼痕需要预热、衰减、可被引爆，因此它买的是上限；直伤买的是稳定。</li>
            <li><strong>约束：</strong>平均每回合消耗 ${energyPerTurn.toFixed(2)} 点能量，几乎用满 3 点。若能量总是溢出，选择就没有成本；当前数值下，费用确实是稀缺资源。</li>
            <li><strong>边界：</strong>${b.policy} 只是可重复的自动玩家，不是最优解，也不等于真人体验。它适合回答“压力在哪一段、伤害由谁贡献、改参数会往哪走”，不能证明“游戏一定好玩”。</li>
          </ul>
        </article>
      </div>
    </section>`;
}

function renderSandboxEmpty() {
  return `<div class="sandbox-empty">调一个参数，再点击“运行情景模拟”。你会得到一组与基线同种子、同策略、同局数的对照结果。</div>`;
}

function formatMetric(value, digits = 1) {
  return value === null || value === undefined || Number.isNaN(Number(value))
    ? "—"
    : Number(value).toFixed(digits);
}

function renderSandboxResult() {
  const sb = ui.sandbox;
  if (sb.running) {
    return `<div class="sandbox-loading"><span class="spinner" aria-hidden="true"></span><span>正在后台运行 ${SNAPSHOT.sandboxRuns} 局固定种子模拟……</span></div>`;
  }
  if (sb.error) {
    return `<div class="sandbox-empty">情景模拟没有完成：${esc(sb.error)}。可以恢复基线后重试。</div>`;
  }
  if (!sb.result) return renderSandboxEmpty();
  const base = SNAPSHOT.sandboxBaseline;
  const r = sb.result;
  const rows = [
    {
      label: "通关率",
      base: `${fixed1(base.winRate)}%`,
      cur: `${fixed1(r.winRate)}%`,
      delta: r.winRate - base.winRate,
      digits: 1,
      suffix: " pp",
      goodWhenPositive: true,
    },
    {
      label: "平均回合",
      base: formatMetric(base.avgTurns),
      cur: formatMetric(r.avgTurns),
      delta: r.avgTurns - base.avgTurns,
      digits: 1,
      suffix: "",
      goodWhenPositive: null,
    },
    {
      label: "通关时平均生命",
      base: formatMetric(base.avgHpOnWins),
      cur: formatMetric(r.avgHpOnWins),
      delta:
        r.avgHpOnWins === null || base.avgHpOnWins === null
          ? null
          : r.avgHpOnWins - base.avgHpOnWins,
      digits: 1,
      suffix: "",
      goodWhenPositive: true,
    },
    {
      label: "灼痕伤害占比",
      base: `${fixed1(base.burnShare)}%`,
      cur: `${fixed1(r.burnShare)}%`,
      delta: r.burnShare - base.burnShare,
      digits: 1,
      suffix: " pp",
      goodWhenPositive: null,
    },
    {
      label: "每点能量伤害",
      base: Number(base.dmgPerEnergy).toFixed(2),
      cur: Number(r.dmgPerEnergy).toFixed(2),
      delta: r.dmgPerEnergy - base.dmgPerEnergy,
      digits: 2,
      suffix: "",
      goodWhenPositive: true,
    },
  ];
  const rowsHtml = rows
    .map((row) => {
      let deltaClass = "delta-zero";
      let deltaText = "±0";
      if (row.delta === null || !Number.isFinite(row.delta)) {
        deltaText = "—";
      } else if (Math.abs(row.delta) < 0.0001) {
        deltaText = "±0";
      } else {
        const positive = row.delta > 0;
        deltaText = `${positive ? "+" : ""}${row.delta.toFixed(row.digits)}${row.suffix}`;
        deltaClass = positive ? "delta-pos" : "delta-neg";
      }
      return `
        <tr>
          <td>${row.label}</td>
          <td class="num">${row.base}</td>
          <td class="num">${row.cur}</td>
          <td class="num delta ${deltaClass}">${deltaText}</td>
        </tr>`;
    })
    .join("");
  const mods = r.modifiers || {};
  return `
    <p class="scenario-label">情景：敌方生命 <b>${Math.round((mods.enemyHpMult ?? 1) * 100)}%</b> · 敌方攻击 <b>${Math.round((mods.enemyAttackMult ?? 1) * 100)}%</b> · 战后回复 <b>${CONFIG.healBetweenBattles + (mods.healBonus ?? 0)} 点</b> · n=${r.runs}</p>
    <table class="comparison">
      <thead><tr><th>指标</th><th>基线（n=${base.runs}）</th><th>情景（n=${r.runs}）</th><th>变化</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>`;
}

/* -------------------------------------------------------------------------- */
/* Design view                                                                */
/* -------------------------------------------------------------------------- */

const DESIGN_CARD_ROWS = [
  ["strike", "6 直伤", "基准单位：1 能量 ≈ 6 点直伤"],
  ["guard", "5 护盾", "防守略低于纯攻，但可精确兑掉来袭伤害"],
  ["kindle", "4 灼痕 = 潜在 7 伤", "延迟收益：用时间换更高的每能量上限"],
  ["flip", "抽 2", "用 1 点能量和 1 张手牌换节奏"],
  ["overprint", "3 直伤 + 2 灼痕 = 6", "即时 + 延迟的混合收益"],
  ["afterflame", "3 灼痕（潜在 4）+ 抽 1", "把灼痕与过牌压缩到一张牌"],
  ["bellows", "B → 2B", "组合放大器：灼痕越高，翻倍越值钱"],
  ["detonate", "2B 直伤，清空灼痕", "把未来跳伤提前兑现；同时放弃后续衰减收益"],
  ["fieryPlume", "5 伤；有灼痕时 8 伤", "条件收益：鼓励维持灼痕状态"],
  ["vigil", "7 护盾 + 抽 1", "加强防守同时过牌，防止断节奏"],
  ["ironLedger", "14 护盾", "2 费 7 盾/能量，防守端的大牌"],
  ["moltenStrike", "15 直伤", "2 费 7.5 伤/能量，直伤端的大牌"],
  ["volley", "0 费 · 3 伤", "零费补刀，提高每点能量的边际效率"],
  ["borrowFire", "+1 能量 / −3 生命", "把生命换成行动点；强但带有真实代价"],
];

function renderDesign() {
  const b = SNAPSHOT.baseline;
  const directPct = (b.avgCardDamage / b.avgDamageDealt) * 100;
  const cardRows = DESIGN_CARD_ROWS.map(([id, value, note]) => {
    const card = CARDS[id];
    const type = CARD_TYPES[card.type];
    return `
      <tr>
        <td class="card-name">${card.name}</td>
        <td class="num">${card.cost}</td>
        <td><span class="type-chip" style="--chip-color:${type.color}">${type.label}</span></td>
        <td class="text-strong">${value}</td>
        <td>${note}</td>
      </tr>`;
  }).join("");
  const burnTable = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((stacks) => `<span>${stacks} 层 → <b>${burnProjection(stacks)}</b> 伤</span>`)
    .join("");
  const clearance = b.clearRates.map((x) => `${fixed1(x)}%`).join(" / ");
  return `
    <section class="view view--design" aria-label="设计手记">
      <div class="design-hero">
        <div class="eyebrow">DESIGN NOTES / PROCESS</div>
        <h1>把“手感”拆成可以验证的数。</h1>
        <p>《余烬账簿》不是为了模拟商业卡牌的全部系统，而是把一次数值迭代压缩成一个可玩、可验证、可解释的 5–8 分钟切片。目标不是让数字看起来复杂，而是让每一个数字都能回答一个设计问题。</p>
      </div>

      <div class="design-grid">
        <article class="doc-card">
          <h2>01 · 设计目标与验收口径</h2>
          <ul class="doc-list">
            <li><strong>学得会：</strong>首关承担规则教学，让玩家在低风险下理解能量、护盾与灼痕；终局再提高强度压力。</li>
            <li><strong>有张力：</strong>自动策略通关率目标落在 <strong>70–80%</strong>；实际 ${b.runs} 局为 <strong>${fixed1(b.winRate)}%</strong>，通关局平均只剩 <strong>${fixed1(b.avgHpOnWins)}</strong> 点生命。</li>
            <li><strong>不是单线数值：</strong>灼痕伤害占比目标约 <strong>45–55%</strong>；实际 ${fixed1(b.burnShare)}%，直接伤害仍占 ${fixed1(directPct)}%。</li>
            <li><strong>费用有意义：</strong>3 能量、每回合抽 5、回合末弃牌，让每一点费用都要在攻防之间取舍。</li>
          </ul>
          <div class="doc-kpis">
            <span class="pill"><b>${b.runs}</b> 局固定种子</span>
            <span class="pill"><b>${fixed1(b.avgTurnsOnWins)}</b> 平均通关回合</span>
            <span class="pill"><b>${b.policy}</b></span>
          </div>
        </article>

        <article class="doc-card">
          <h2>02 · 核心公式</h2>
          <div class="formula">玩家实际承伤 = max(0, 敌方意图 − 当前护盾)<small>护盾在你的下个回合开始时清零，所以“这回合多举的盾”不能自动留给下一回合。</small></div>
          <div class="formula">灼痕：B 层 → 造成 B 伤害 → B ← ⌊B / 2⌋<small>在敌方回合开始时先于攻击结算；若因此击杀，本次敌方攻击不执行。这个顺序本身就是策略：灼痕既是伤害，也是“封住一次攻击”的条件。</small></div>
          <div class="formula">T(B) = B + ⌊B/2⌋ + ⌊B/4⌋ + …<small>未被引爆或打断时，B 层灼痕的理论总伤约为 2B。实际收益会被击杀、爆燃清空或战斗结束截断，因此 4 层“值 7 点”不是无条件到手。</small></div>
          <div class="burn-table">${burnTable}</div>
        </article>

        <article class="doc-card doc-card--wide">
          <h2>03 · 卡牌价值预算</h2>
          <p>先定“1 能量 ≈ 6 点直伤”的基准，再让每张牌用不同的条件、延迟或代价换效率。灼痕的“潜在总伤”按完整跳完计算；它是标称价值，不是保证收益。</p>
          <div class="table-scroll">
            <table class="spec-table spec-table--scroll">
              <thead><tr><th>卡牌</th><th class="num">费用</th><th>类型</th><th>标称价值</th><th>为什么存在</th></tr></thead>
              <tbody>${cardRows}</tbody>
            </table>
          </div>
          <p class="table-note">“潜在灼痕伤害”忽略了被击杀、提前引爆或战斗结束截断的情况，因此仅用于预算与比较，不能直接当作每张牌的实际强度。</p>
        </article>

        <article class="doc-card doc-card--wide">
          <h2>04 · 调参记录：让变化有依据</h2>
          <div class="table-scroll">
            <table class="spec-table spec-table--scroll">
              <thead><tr><th>阶段</th><th>改了什么</th><th>模拟观察到什么</th><th>下一步判断</th></tr></thead>
              <tbody>
                <tr>
                  <td><span class="iteration-badge">v0.1</span></td>
                  <td>5 张「薪火」+ 1 张「引燃」；战后回复 8；敌人生命 30 / 44 / 66</td>
                  <td>100 局自动策略通关率 100%，通关平均剩余生命 30.9</td>
                  <td>终局太安全；需要提高后段压力，并让灼痕体系更有存在感</td>
                </tr>
                <tr>
                  <td><span class="iteration-badge">v0.2</span></td>
                  <td>起始牌组改为 4「薪火」+ 2「引燃」；校准模拟策略对延迟伤害的估值</td>
                  <td>100 局仍 100% 通关，灼痕伤害占比约 50%</td>
                  <td>伤害结构有了，但压力仍不足；开始提高敌人生命 / 攻击并降低回复</td>
                </tr>
                <tr>
                  <td><span class="iteration-badge">v0.3</span></td>
                  <td>最终定稿：敌人 34 / 52 / 80；第二、三关意图伤害上调；战后回复 8 → 6；「爆燃」定为 1 费 ×2</td>
                  <td>${b.runs} 局：通关率 ${fixed1(b.winRate)}%；通关时平均生命 ${fixed1(b.avgHpOnWins)}；平均 ${fixed1(b.avgTurnsOnWins)} 回合；灼痕占比 ${fixed1(b.burnShare)}%；逐关击破率 ${clearance}</td>
                  <td>进入“有压力但可完成”的区间；把随机种子、策略和模拟器一起公开，接受复核</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="table-note">v0.1–v0.2 使用 100 局做快速筛查，最终用 ${b.runs} 局固定种子复核。模拟策略在开发中调整过对灼痕的估值权重；它属于评估器的校准，不改动游戏规则或玩家数值。</p>
          <p class="table-note"><strong>敏感度探查（120 局）：</strong>敌方生命 +10% → 通关率 79.2% → 47.5%；敌方攻击 +15% → 4.2%；战后回复 −2 → 66.7%。终局已处在高敏感区间，继续上调难度的边际风险远高于前期；这也解释了为什么沙盒的“+5%”就可能明显改变结果。</p>
        </article>

        <article class="doc-card">
          <h2>05 · 为什么它体现数值规划能力</h2>
          <ul class="doc-list">
            <li><strong>先定义价值锚点：</strong>“1 能量 ≈ 6 点直伤”给出预算坐标，再讨论某张牌是超模、条件收益还是风险补偿。</li>
            <li><strong>把机制翻译成公式：</strong>灼痕的衰减是等比数列，护盾是跨回合边界条件，翻倍类效果是乘区——这些都能被量化与验证。</li>
            <li><strong>用模拟看二阶效应：</strong>单看卡面看不出牌序、抽牌与敌人意图循环的影响；模拟暴露了“终局太安全”和“灼痕只是点缀”这类问题。</li>
            <li><strong>不把数据当装饰：</strong>最终的目标区间、调参记录、沙盒与局限都写在页面上，而不是只放一个漂亮的胜率。</li>
          </ul>
        </article>

        <article class="doc-card">
          <h2>06 · 已知边界</h2>
          <ul class="doc-list">
            <li><strong>自动策略不是真人：</strong>${b.policy} 会枚举当前回合的手牌序列，但不是全局最优；真人会犯错，也会找到策略外的打法。</li>
            <li><strong>样本不是统计证明：</strong>${b.runs} 局固定种子用于可复现的相对比较，不提供置信区间；“能通关”不等于“好玩”。</li>
            <li><strong>范围是垂直切片：</strong>3 场战斗、14 张牌、无商店 / 升级 / meta 成长；没有美术、音效与剧情资产。</li>
            <li><strong>无第三方素材：</strong>所有名称、数值、界面、SVG / CSS 视觉均为本项目原创；字体使用系统中文字体，不打包受版权保护的外部素材。</li>
          </ul>
        </article>
      </div>
    </section>`;
}

/* -------------------------------------------------------------------------- */
/* State changes                                                              */
/* -------------------------------------------------------------------------- */

function renderApp() {
  const viewHtml = ui.view === "lab" ? renderLab() : ui.view === "design" ? renderDesign() : renderPlay();
  app.innerHTML = `
    ${renderTopbar()}
    <main class="app-shell">
      ${viewHtml}
      ${renderFooter()}
    </main>
    ${renderOverlay()}`;
}

function render() {
  renderApp();
}

function setView(view) {
  if (!VALID_VIEWS.includes(view)) return;
  ui.view = view;
  ui.overlay = null;
  const targetHash = view === "play" ? "#play" : `#${view}`;
  if (location.hash !== targetHash) {
    history.replaceState(null, "", targetHash);
  }
  render();
  window.scrollTo({ top: 0, behavior: "auto" });
}

function restart() {
  ui.game = startRun(nextSeed());
  ui.overlay = null;
  render();
}

function getSimWorker() {
  if (simWorker) return simWorker;
  simWorker = new Worker(new URL("./sim-worker.js", import.meta.url), { type: "module" });
  simWorker.onmessage = (event) => {
    const { id, result, error } = event.data || {};
    const pending = pendingSimulations.get(id);
    if (!pending) return;
    pendingSimulations.delete(id);
    if (error) pending.reject(new Error(error));
    else pending.resolve(result);
  };
  simWorker.onerror = (event) => {
    const error = new Error(event.message || "模拟 Worker 出错");
    for (const pending of pendingSimulations.values()) pending.reject(error);
    pendingSimulations.clear();
    simWorker?.terminate();
    simWorker = null;
  };
  return simWorker;
}

async function requestSimulation(modifiers) {
  if (typeof Worker === "undefined") {
    const { simulateBatch } = await import("./simulator.js");
    return simulateBatch({
      runs: SNAPSHOT.sandboxRuns,
      seedStart: SNAPSHOT.sandboxBaseline.seedStart,
      modifiers,
    });
  }
  return new Promise((resolve, reject) => {
    const id = ++requestSeq;
    pendingSimulations.set(id, { resolve, reject });
    try {
      getSimWorker().postMessage({
        id,
        modifiers,
        runs: SNAPSHOT.sandboxRuns,
        seedStart: SNAPSHOT.sandboxBaseline.seedStart,
      });
    } catch (error) {
      pendingSimulations.delete(id);
      reject(error);
    }
  });
}

async function runSandbox() {
  const sb = ui.sandbox;
  if (sb.running) return;
  sb.running = true;
  sb.error = null;
  sb.result = null;
  render();
  const modifiers = {
    enemyHpMult: sb.hp / 100,
    enemyAttackMult: sb.atk / 100,
    healBonus: sb.heal,
  };
  try {
    sb.result = await requestSimulation(modifiers);
  } catch (error) {
    sb.error = error?.message || "未知错误";
  } finally {
    sb.running = false;
    if (ui.view === "lab") render();
  }
}

function updateSandboxLabel(key) {
  const output = app.querySelector(`[data-output="${key}"]`);
  if (!output) return;
  if (key === "hp" || key === "atk") output.textContent = `${ui.sandbox[key]}%`;
  if (key === "heal") output.textContent = `${CONFIG.healBetweenBattles + ui.sandbox.heal} 点`;
}

/* -------------------------------------------------------------------------- */
/* Events                                                                     */
/* -------------------------------------------------------------------------- */

app.addEventListener("click", (event) => {
  const backdrop = event.target.closest(".overlay[data-dismissible='true']");
  if (backdrop && event.target === backdrop) {
    ui.overlay = null;
    render();
    return;
  }
  const trigger = event.target.closest("[data-action]");
  if (!trigger || trigger.disabled) return;
  const action = trigger.dataset.action;
  switch (action) {
    case "switch-view":
      setView(trigger.dataset.view);
      break;
    case "restart":
      restart();
      break;
    case "play-card": {
      const uid = Number(trigger.dataset.uid);
      if (canPlay(ui.game, uid)) {
        playCard(ui.game, uid);
        render();
      }
      break;
    }
    case "end-turn":
      if (ui.game.phase === "battle") {
        endTurn(ui.game);
        render();
      }
      break;
    case "choose-reward": {
      if (ui.game.phase === "reward") {
        chooseReward(ui.game, Number(trigger.dataset.index));
        render();
      }
      break;
    }
    case "show-rules":
      ui.overlay = "rules";
      render();
      break;
    case "show-deck":
      ui.overlay = "deck";
      render();
      break;
    case "close-overlay":
      ui.overlay = null;
      render();
      break;
    case "sandbox-run":
      runSandbox();
      break;
    case "sandbox-reset":
      ui.sandbox.hp = 100;
      ui.sandbox.atk = 100;
      ui.sandbox.heal = 0;
      ui.sandbox.result = null;
      ui.sandbox.error = null;
      render();
      break;
    default:
      break;
  }
});

app.addEventListener("input", (event) => {
  const input = event.target.closest("[data-sandbox]");
  if (!input || ui.sandbox.running) return;
  const key = input.dataset.sandbox;
  ui.sandbox[key] = Number(input.value);
  updateSandboxLabel(key);
  if (ui.sandbox.result) {
    ui.sandbox.result = null;
    const resultBox = document.getElementById("sandbox-result");
    if (resultBox) resultBox.innerHTML = renderSandboxEmpty();
  }
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && ui.overlay) {
    ui.overlay = null;
    render();
    return;
  }
  if (ui.view !== "play" || ui.overlay || ui.game.phase !== "battle") return;
  if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) return;
  if (/^[1-5]$/.test(event.key)) {
    const card = ui.game.hand[Number(event.key) - 1];
    if (card && canPlay(ui.game, card.uid)) {
      playCard(ui.game, card.uid);
      render();
      event.preventDefault();
    }
  } else if (event.key.toLowerCase() === "e") {
    endTurn(ui.game);
    render();
    event.preventDefault();
  }
});

window.addEventListener("hashchange", () => {
  const next = viewFromHash();
  if (next !== ui.view) {
    ui.view = next;
    ui.overlay = null;
    render();
  }
});

// 调试 / 自动化入口：只读当前 UI 状态，不参与任何游戏逻辑。
window.__emberLedger = {
  getState: () => ui.game,
  getView: () => ui.view,
};

render();
