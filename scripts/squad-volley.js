/**
 * sta2e-toolkit | squad-volley.js
 *
 * A squad attack drawn as a volley: every member that took part fires its own
 * weapon from its own token at the same target, a beat apart, and the leader's
 * shot — the one carrying the shield and hull impact and the damage visuals —
 * lands last. All of them show the same hit or miss.
 *
 * The member shots are cosmetic: no impact, no repeat by damage, so the target
 * is not drawn being hit several times over. They go through `fireWeapon`, which
 * broadcasts itself the way the leader's shot always has, so this runs on the
 * one client that plays the attack animation and needs no socket of its own.
 *
 * `memberTokenIds` is the squad attack's list (squad.js `getSquadAttack`),
 * carried on the damage payloads as `squadMemberTokenIds`. The leader is in it
 * and is skipped here.
 */

import { fireWeapon, getWeaponConfig } from "./weapon-configs.js";
import { volleySchedule } from "./squad-data.js";

const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));

function _memberWeapon(token, weaponName, type) {
  return Array.from(token?.actor?.items ?? [])
    .find(i => i.name === weaponName && (!type || i.type === type)) ?? null;
}

/**
 * The other members of a squad attack, as tokens on this canvas.
 * @returns {Token[]}
 */
export function volleyMembers(memberTokenIds, leaderTokenId) {
  return Array.from(memberTokenIds ?? [])
    .filter(id => id && id !== leaderTokenId)
    .map(id => canvas.tokens?.get(id))
    .filter(t => t && !t.document?.hidden);
}

/**
 * Fire the members' shots, then the leader's.
 * @param {object} p
 * @param {string[]} p.memberTokenIds  the squad attack's members, leader included
 * @param {Token}    p.leader
 * @param {Token[]}  p.targets
 * @param {boolean}  p.isHit
 * @param {string}   p.weaponName
 * @param {string}   p.weaponType      "starshipweapon2e" | "characterweapon2e"
 * @param {object}   [p.fireOpts]      extra fireWeapon options for member shots (salvoMode, useStun)
 * @param {() => Promise} p.fireLeader the leader's own shot, as the caller always played it
 */
export async function playSquadVolley({ memberTokenIds, leader, targets, isHit, weaponName, weaponType, fireOpts = {}, fireLeader }) {
  const members = volleyMembers(memberTokenIds, leader?.id);
  if (!members.length || !targets?.length) return fireLeader?.();

  const { delays, leaderAt } = volleySchedule(members.length);
  const shots = members.map((m, i) => (async () => {
    await sleep(delays[i]);
    const weapon = _memberWeapon(m, weaponName, weaponType);
    const config = weapon ? getWeaponConfig(weapon) : null;
    if (!config) return;
    try {
      await fireWeapon(config, isHit, m, targets, {
        ...fireOpts,
        weapon,
        repeatCount: 1,
        finalDamage: 0,
        shieldImpact: null,
        hullImpact: null,
      });
    } catch (err) {
      console.warn(`STA2e Toolkit | Squad volley shot from ${m.name} failed:`, err);
    }
  })());

  await sleep(leaderAt);
  try { await fireLeader?.(); }
  finally { await Promise.allSettled(shots); }
}
