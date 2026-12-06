// node tests/complication-squad.mjs
//
// The working COMPLICATIONS card and the optional squad rule: a squad's attack
// gets a card even with nothing else to choose, each Defeated member cancels one
// complication (so it no longer reduces the damage), Done takes those members out
// of the fight, and the task kind is posted for a squad with no gear to break.
// ChatMessage, Hooks, fromUuid and the tokens are stubbed.
import assert from 'node:assert/strict';

const hooks = {};
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); } };
const fire = (name, ...args) => (hooks[name] ?? []).forEach(fn => fn(...args));
globalThis.game = {
  user: { id: 'gm', isGM: true },
  users: Object.assign([{ id: 'gm', isGM: true }], { filter: Array.prototype.filter }),
  settings: { get: (_m, k) => (k === 'squadRules' ? true : null) },
  i18n: { localize: k => k },
};
globalThis.foundry = {
  applications: { api: {} },
  utils: { randomID: () => 'claim1', deepClone: o => structuredClone(o) },
  data: { operators: {} },
};

// ── message stub: flat-key updates into flags ─────────────────────────────
const posted = [];
let mid = 0;
globalThis.ChatMessage = {
  async create(data) {
    const m = {
      id: `m${++mid}`, content: data.content, whisper: data.whisper, flags: structuredClone(data.flags),
      async update(u) {
        for (const [k, v] of Object.entries(u)) {
          if (k === 'content') { this.content = v; continue; }
          const path = k.split('.');
          let o = this;
          while (path.length > 1) { const p = path.shift(); o = (o[p] ??= {}); }
          o[path[0]] = structuredClone(v);
        }
        fire('updateChatMessage', this);
      },
    };
    posted.push(m);
    return m;
  },
};

// ── tokens: a ground squad member to Defeat ───────────────────────────────
function member(id) {
  const actor = {
    type: 'character', hasPlayerOwner: false, system: { npcType: 'minor' }, items: [], statuses: new Set(),
    async toggleStatusEffect(s, { active }) { if (active) this.statuses.add(s); },
  };
  return {
    id, name: id, actorId: 'jh', actor, uuid: `Scene.s.Token.${id}`, _flags: { squad: 'S' },
    getFlag(_m, k) { return k === 'conditions' ? (this._flags.conditions ?? []) : this._flags[k]; },
    async setFlag(_m, k, v) { this._flags[k] = v; },
  };
}
const tokens = { B: member('B'), C: member('C') };
globalThis.fromUuid = async uuid => Object.values(tokens).find(t => t.uuid === uuid) ?? null;

const { registerComplicationCards, requestComplicationResolution, postTaskComplicationCard, finishComplicationCard } =
  await import('../scripts/complication-card.js');
registerComplicationCards();

const attacker = { uuid: 'Actor.jh', name: "Jem'Hadar", items: { contents: [] } };
const squadMembers = [{ uuid: tokens.B.uuid, name: 'B' }, { uuid: tokens.C.uuid, name: 'C' }];
const FLAG = m => m.flags['sta2e-toolkit'].complicationCard;

// ── nothing to choose without a squad: no card, every complication a penalty ─
{
  const r = await requestComplicationResolution({ total: 2, attackerIsNpc: false, actor: attacker });
  assert.deepEqual([r.penalty, posted.length], [2, 0], 'no card when there is nothing to choose');
}

// ── a squad attack: Defeat a member to cancel one ─────────────────────────
{
  const pending = requestComplicationResolution({ total: 2, attackerIsNpc: false, actor: attacker, squadMembers });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(posted.length, 1, 'a squad gets a card even with no gear or buy-off');
  const msg = posted[0];
  assert.deepEqual(FLAG(msg).squadMembers.map(m => m.name), ['B', 'C']);
  assert.match(msg.content, /hits the whole squad/, 'the card says what an unspent complication does');

  // The GM picks B on the card (the click handler writes exactly this).
  const st = structuredClone(FLAG(msg));
  st.defeats = [squadMembers[0]];
  await msg.update({ 'flags.sta2e-toolkit.complicationCard': st });
  await finishComplicationCard(msg);

  const result = await pending;
  assert.equal(result.total, 1, 'the Defeat resolved one complication outright');
  assert.equal(result.penalty, 1, 'only the other one reduces the damage');
  assert.equal(tokens.B._flags.squadDefeated, true, 'B is flagged out of the squad');
  assert.equal(tokens.B._flags.conditions, undefined, 'its down state is left to the GM');
  assert.equal(tokens.C._flags.squadDefeated, undefined, 'C is not');
  assert.match(msg.content, /B is Defeated/);

  // A second Done does nothing.
  await finishComplicationCard(msg);
  assert.equal(tokens.B._flags.squadDefeated, true);
}

// ── the task kind: posted for a squad even with no gear to break ──────────
{
  assert.equal(await postTaskComplicationCard({ total: 1, actor: attacker }), null, 'no gear, no squad: no card');
  const m = await postTaskComplicationCard({ total: 1, actor: attacker, squadMembers });
  assert.ok(m, 'a squad roll gets one');
  assert.equal(FLAG(m).kind, 'task');
  assert.equal(FLAG(m).squadMembers.length, 2);
}

console.log('complication-squad: all assertions passed');
