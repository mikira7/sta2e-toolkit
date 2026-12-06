/**
 * sta2e-toolkit | squad-data.js
 *
 * The rules of the optional squad rule, with no Foundry in them. A leaf with
 * **no imports**, so tests load it under node and squad.js, the roller and the
 * Combat HUD can all share one answer.
 *
 * A squad is several minor NPCs (or NPC ships) of the same type acting as one.
 * The leader rolls; every other member adds an assist die. On a hit:
 *   - ground: Severity +1 for every TWO NPCs in the squad;
 *   - ship:   Damage +1 for every ship in the squadron after the leader
 *             (the system's Squadron trait counts the same way, size − 1).
 * The squad may still buy dice, but only one.
 */

/** Most dice a squad may buy for one roll, on top of its squad dice. */
export const SQUAD_MAX_PURCHASED_DICE = 1;

/** Fewest members that make a squad. */
export const SQUAD_MIN_SIZE = 2;

/**
 * The bonus a squad's hit adds.
 * @param {number} size  members taking part, the leader included
 * @param {"ground"|"ship"} kind
 * @returns {number} extra Severity (ground) or Damage (ship)
 */
export function squadAttackBonus(size, kind) {
  const n = Math.floor(Number(size) || 0);
  if (n < SQUAD_MIN_SIZE) return 0;
  if (kind === "ship") return n - 1;
  if (kind === "ground") return Math.floor(n / 2);
  return 0;
}

/** What the bonus is called on a card: "Squad +2" / "Squadron +2". */
export function squadBonusLabel(kind, bonus) {
  if (!bonus) return "";
  return `${kind === "ship" ? "Squadron" : "Squad"} +${bonus}`;
}

/**
 * Can these tokens form one squad?
 * @param {Array<{name: string, baseActorId: string|null, kind: "ground"|"ship"|null}>} members
 *   `kind` is null for a token that cannot join any squad (a player's token,
 *   a notable NPC, something with no actor).
 * @returns {{ok: true, kind: string} | {ok: false, reason: string}}
 */
export function checkSquadGroup(members) {
  const list = Array.from(members ?? []);
  if (list.length < SQUAD_MIN_SIZE) {
    return { ok: false, reason: `A squad needs at least ${SQUAD_MIN_SIZE} tokens.` };
  }
  const bad = list.find(m => !m.kind);
  if (bad) {
    return { ok: false, reason: `${bad.name} cannot join a squad: only minor NPCs and NPC ships can.` };
  }
  const kind = list[0].kind;
  const otherKind = list.find(m => m.kind !== kind);
  if (otherKind) {
    return { ok: false, reason: `${otherKind.name} cannot join: a squad is all ground NPCs or all ships.` };
  }
  const base = list[0].baseActorId;
  const otherType = list.find(m => !m.baseActorId || m.baseActorId !== base);
  if (otherType) {
    return { ok: false, reason: `${otherType.name} is not the same type as ${list[0].name}: every member must come from the same actor.` };
  }
  return { ok: true, kind };
}

/**
 * Extra Impact a squad's successful extended-task roll adds: +1 per TWO
 * members, for ground squads and squadrons alike (the ground rule; only a
 * squadron's damage counts per ship).
 * @param {number} size  members taking part, the leader included
 * @param {"ground"|"ship"} [_kind]  ignored — kept so callers need not change
 */
export function squadImpactBonus(size, _kind) {
  return squadAttackBonus(size, "ground");
}

/** Momentum (Threat for an NPC) to carry a hit on a squad member on to one more member. */
export const SQUAD_EXTRA_HIT_COST = 2;
/** The same with an Area weapon. */
export const SQUAD_EXTRA_HIT_COST_AREA = 1;

/**
 * What hitting one more member of the target's squad costs: 2, Repeatable, or
 * 1 when the attack has the Area quality.
 */
export function squadExtraHitCost(area = false) {
  return area ? SQUAD_EXTRA_HIT_COST_AREA : SQUAD_EXTRA_HIT_COST;
}

/** Gap between two member shots in a squad volley, and the random spread on each. */
export const VOLLEY_STEP_MS = 220;
export const VOLLEY_JITTER_MS = 110;

/**
 * When each member of a squad volley fires, from the start of the volley, and
 * when the leader's shot (the one with the impact) follows them.
 * @param {number} n  member shots, the leader not counted
 * @param {() => number} rand  0..1
 * @returns {{delays: number[], leaderAt: number}}
 */
export function volleySchedule(n, rand = Math.random) {
  const delays = [];
  for (let i = 0; i < n; i++) {
    delays.push(Math.round(i * VOLLEY_STEP_MS + rand() * VOLLEY_JITTER_MS));
  }
  const last = delays.length ? Math.max(...delays) : -VOLLEY_STEP_MS;
  return { delays, leaderAt: n ? last + VOLLEY_STEP_MS : 0 };
}

/**
 * Which dice-purchase slots a roll offers, and how many extra dice the payment
 * UI may reach (the free die counts toward that number, as it does in the
 * roller's slot maths). A squad buys one die at most: one slot, or two with a
 * free die (the free die plus the one bought die, which then costs 2).
 * @returns {{slots: number, maxExtra: number, thresholds: number[]}}
 */
export function purchaseLimits({ squad = false, freeDie = false } = {}) {
  if (squad) {
    return freeDie
      ? { slots: 2, maxExtra: 1 + SQUAD_MAX_PURCHASED_DICE, thresholds: [0, 2] }
      : { slots: 1, maxExtra: SQUAD_MAX_PURCHASED_DICE, thresholds: [0, 1] };
  }
  return freeDie
    ? { slots: 5, maxExtra: 3, thresholds: [0, 2, 5] }
    : { slots: 6, maxExtra: 3, thresholds: [0, 1, 3, 6] };
}

/** Gap between squadron members setting off after the leader (ms). */
export const FOLLOW_STEP_MS = 180;

/**
 * Where each member of a squadron flies when one of them moves: the mover's
 * destination plus the member's own offset from the mover, so the formation
 * keeps its shape. Members set off one after another, FOLLOW_STEP_MS apart.
 * All points are token centres.
 * @param {{x:number,y:number}} leaderCenter
 * @param {{x:number,y:number}} destination  the leader's destination centre
 * @param {Array<{id:string, center:{x:number,y:number}}>} members  the others
 * @returns {Array<{id:string, destination:{x:number,y:number}, delayMs:number}>}
 */
export function squadFollowPlan(leaderCenter, destination, members) {
  if (!leaderCenter || !destination) return [];
  const dx = Number(destination.x) - Number(leaderCenter.x);
  const dy = Number(destination.y) - Number(leaderCenter.y);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return [];
  return Array.from(members ?? [])
    .filter(m => m?.id && Number.isFinite(m.center?.x) && Number.isFinite(m.center?.y))
    .map((m, i) => ({
      id: m.id,
      destination: { x: m.center.x + dx, y: m.center.y + dy },
      delayMs: (i + 1) * FOLLOW_STEP_MS,
    }));
}
