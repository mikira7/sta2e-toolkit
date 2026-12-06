// node tests/squad-card.mjs
//
// The Working Results card shows a squad's assist dice (rollData.crewAssistDice,
// marked `squad`) under their own heading in every skin. They carry the pool key
// `crew-assist`, which no reroll lists as eligible, so they are shown, not picked.
import assert from 'node:assert/strict';

let theme = 'lcars-tng';
globalThis.game = { settings: { get: (_m, key) => key === 'hudTheme' ? theme : undefined } };

// ── A view shaped like buildPlayerRollCardHtml's ──────────────────────────────
const diceRow = (dice, pool = 'crew', opts = {}) => {
  const size = opts.size ?? 32;
  return `<div style="display:flex;flex-wrap:wrap;gap:2px;justify-content:center;">${
    dice.map((d, i) => {
      const col = d.crit ? '#ffef3a' : d.success ? '#f6c36d' : d.complication ? '#d92222' : '#6a5418';
      const lbl = d.crit
        ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;"><span style="font-size:8px;letter-spacing:-1px;">★★</span><span style="font-size:12px;">${d.value}</span></span>`
        : `<span style="font-size:12px;">${d.value}</span>`;
      return `<span class="sta2e-card-die" data-pool="${pool}" data-index="${i}" style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;vertical-align:middle;">`
        + `<img src="${D20}" style="position:absolute;top:0;left:0;width:${size}px;height:${size}px;opacity:0.2;pointer-events:none;" alt=""/>`
        + `<span style="position:relative;z-index:1;color:${col};font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;">${lbl}</span></span>`;
    }).join('')}</div>`;
};

let TOKENS = { momentum: 'modules/sta2e-toolkit/assets/momentum.svg', threat: 'modules/sta2e-toolkit/assets/threat.svg' };
const D20 = 'icons/svg/d20-grey.svg';
const renderResourceTokens = (label, count, type, color, size = 21) => {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return '';
  return `<span style="display:inline-flex;align-items:center;gap:6px;"><span style="font-size:9px;color:#b78a20;font-weight:700;text-transform:uppercase;">${label}</span>`
    + `<span style="display:inline-flex;gap:3px;">${Array.from({ length: n }, () =>
      `<img src="${TOKENS[type]}" style="width:${size}px;height:${size}px;border-radius:50%;filter:drop-shadow(0 0 2px ${color});" />`).join('')}</span></span>`;
};
const rerollButtonBody = rb => `<span class="sta2e-rr-name">${rb.label}</span>${rb.cost ? `<span class="sta2e-rr-cost">${rb.cost}</span>` : ''}`;

function view(over = {}, roll = {}) {
  const rollData = {
    taskLabel: 'Fire Phasers', officerName: 'Lt. Worf',
    crewDice: [{ value: 1, success: true, crit: true }, { value: 9, success: true }, { value: 15 }, { value: 20, complication: true }],
    shipDice: [{ value: 7, success: true }],
    apAssistDice: [{ value: 17 }],
    pendingAssists: [{ name: 'Cmdr. Riker', type: 'direct' }],
    confirmed: false, isAssistRoll: false, crewTarget: 12,
    ...roll,
  };
  return {
    rollData, diceRow, renderResourceTokens, rerollButtonBody, p: 'PAYLOAD',
    passed: true, finalResultLabel: 'Success',
    contextLeftLabel: 'Lt. Worf', contextRightLabel: 'Comp Range 20',
    crewDiceHeading: 'Control + Security (target: 12)',
    shipDiceHeading: 'USS Enterprise · Weapons + Security · (target: 10)',
    namedAssistBlocks: [{ die: { value: 4, success: true }, heading: 'Lt. Cmdr. Data — Assist Die', subHeading: 'Reason + Science' }],
    noteStrips: [
      { tone: 'warn', text: 'Assist dice may not be added: the crew die failed' },
      { tone: 'note', text: 'Persistent: +1 success, +1 complication' },
      { tone: 'bonus', text: 'Call Out Targets: +1 bonus Momentum on success' },
    ],
    traitNotes: [{ name: 'Nebula Interference', label: 'Difficulty', value: 1 }],
    statCells: [['Successes', 4, ''], ['Difficulty', 3, ''], ['Momentum', 1, ''], ['Complic.', 1, ''], ['Result', 'PASS', '']],
    interactiveActive: true, spentVisible: true,
    spentGroups: [['Momentum', 2, 'momentum', '#f2c77a'], ['Threat', 1, 'threat', '#d92222'], ['Personal Threat', 0, 'threat', '#c0a200']],
    gained: { visible: false },
    poolButton: { visible: false },
    showMakeYourOwnLuck: true,
    rerollButtons: [
      { ability: 'detReroll', label: 'Spend Determination', labelShort: 'Reroll Dice', cost: 'Multiple dice' },
      { ability: 'ts', label: 'Targeting Solution', labelShort: 'Reroll a Die' },
      { ability: 'chiefEngineer', label: 'Chief Engineer', labelShort: 'Spend 1 Momentum - Reroll a Die', cost: '1 Momentum' },
    ],
    canGmEditCard: true, confirmLabel: 'Resolve HIT (4 succ.)',
    succeedAtCostButton: { visible: true, label: 'Hit at Cost (+1 Complication)' },
    ...over,
  };
}

const skins = {
  slim: (await import('../scripts/task-card-slim.js')).renderSlimTaskCard,
  tos: (await import('../scripts/task-card-tos.js')).renderTosTaskCard,
  tmp: (await import('../scripts/task-card-tmp.js')).renderTmpTaskCard,
  tng: (await import('../scripts/task-card-tng.js')).renderTngTaskCard,
  ent: (await import('../scripts/task-card-ent.js')).renderEntTaskCard,
  klingon: (await import('../scripts/task-card-klingon.js')).renderKlingonTaskCard,
  romulan: (await import('../scripts/task-card-romulan.js')).renderRomulanTaskCard,
};
const themes = { slim: 'lcars-tng', tos: 'tos-panel', tmp: 'tmp-console', tng: 'lcars-tng', ent: 'ent-panel', klingon: 'klingon', romulan: 'romulan' };

const squadDice = [{ value: 6, success: true, squad: true }, { value: 14, squad: true }];
for (const [name, render] of Object.entries(skins)) {
  theme = themes[name];
  const html = render(view({ crewAssistHeading: 'Squad Assist (target: 12)' }, { crewAssistDice: squadDice }));
  assert.equal((html.match(/data-pool="crew-assist"/g) ?? []).length, 2, `${name}: both squad dice shown`);
  assert.match(html, /Squad Assist/, `${name}: under the squad heading`);
  const none = render(view({}, { crewAssistDice: [] }));
  assert.doesNotMatch(none, /crew-assist/, `${name}: no block without assist dice`);
}
console.log('squad-card: all assertions passed');
