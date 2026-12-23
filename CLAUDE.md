# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Module Overview

`sta2e-toolkit` is a FoundryVTT module for Star Trek Adventures 2nd Edition, running on Foundry **v14** (v14 gotchas: tiles anchor at their center, so tile x/y is the center point; scene background image/color live in the scene's `levels` collection, not the legacy top-level fields). It runs on the `sta` game system. The module is pure ES modules — there is no build step, no bundler, no transpilation, and no test suite. Reload FoundryVTT to see changes.

## Development Workflow

- **No build required.** Edit files directly; FoundryVTT loads them as ES modules from `scripts/main.js`.
- **To test changes:** Reload the FoundryVTT world (`F5` or `/reload` in the browser).
- **Module data path:** `C:\Users\tr2kk\AppData\Local\FoundryVTT\Data\modules\sta2e-toolkit\`

## Architecture

### Entry Point & Initialization

[scripts/main.js](scripts/main.js) is the sole ES module entry point (declared in `module.json`). It:
1. Imports and wires all subsystems in `Hooks.once("init")` / `Hooks.once("ready")`
2. Constructs `CampaignStore`, `StardateHUD`, `ToolkitAPI`, etc.
3. Exposes the public API at `game.sta2eToolkit` (a `ToolkitAPI` instance)
4. Registers the socket handler (`module.sta2e-toolkit`) for cross-client sync

### Public API

[scripts/toolkit-api.js](scripts/toolkit-api.js) — `ToolkitAPI` is the only stable external interface. Macros and external code should use `game.sta2eToolkit` methods rather than importing internals directly. Key methods:
- `getActiveCampaign()`, `getCampaigns()`, `advanceByDuration(delta)`, `setDateTime(data)`
- `broadcastHUDRender()` — call after any world setting change players need to see
- `getZones()`, `getZoneForToken(token)`, `getZoneDistance(tokenA, tokenB)`

### Campaign & Stardate System

[scripts/campaign-store.js](scripts/campaign-store.js) — single source of truth for all campaign data stored in world flags. All reads/writes go through `CampaignStore`.

[scripts/stardate-calc.js](scripts/stardate-calc.js) — era-specific stardate math. Eras: `tng`, `tos`, `ent`, `klingon`, `romulan`, `custom`. The `custom` era uses a configurable `dailyRate` multiplier.

### LCARS Theme System

[scripts/lcars-theme.js](scripts/lcars-theme.js) — **always call `getLcTokens()` at render time, never at module load time.** Theme changes when the active campaign changes. The `LC` pattern used throughout the codebase is a `Proxy` that resolves tokens dynamically:

```js
const LC = new Proxy({}, { get(_, prop) { return getLcTokens()[prop]; } });
```

Themes: `lcars-tng` (orange), `lcars-fc` (First Contact: periwinkle/slate/tan), `tos-panel`, and others for ENT/Klingon/Romulan.

**`lcars-fc` replaced `lcars-tng-blue`.** `RETIRED_THEMES` maps the old id to the new one: `getActiveLcThemeKey` follows it at read time, and `migrateRetiredThemes` (the active GM, on `ready`) rewrites the stored `hudTheme` setting and every campaign's `theme`. The stored values must change because several readers take the raw id rather than calling `getActiveLcThemeKey` — `alert-hud.js`, `stardate-hud.js`, `transporter.js`, `warp-calc.js`, `elevation-ruler.js` and the department colours in `combat-hud-core.js`. A new retirement is one entry in that map.

### Combat HUD

[scripts/combat-hud.js](scripts/combat-hud.js) is a compatibility facade for the split combat HUD modules. Most implementation still lives in [scripts/combat/combat-hud-core.js](scripts/combat/combat-hud-core.js). The split modules contain:
- `CombatHUD` class — draggable floating widget for ship/ground combat
- `BRIDGE_STATIONS`, `TASK_PARAMS` — configuration constants in `scripts/combat/combat-definitions.js`
- Dozens of exported task functions (`applyImpulseForOfficer`, `applyWarpForOfficer`, etc.) called from `main.js` socket/button handlers
- Ship-card destination and Impulse/Warp movement helpers in `scripts/combat/ship-card-movement.js`
- NPC Notable/Major actors spend Threat to avoid deadly injuries (`applyGroundInjury`)

**The console HUD.** Under the Bracket Console themes (`lcars-tng`, `lcars-fc`) the HUD draws as the console ([combat-hud-console.js](scripts/combat/combat-hud-console.js), shape in [styles/combat-hud-console.css](styles/combat-hud-console.css), icons in [combat-hud-icons.js](scripts/combat/combat-hud-icons.js); design source `docs/combat-hud-mockups.html`, Concept A), unless the client setting `combatHudStyle` is `classic`. `_refresh` hands a token's HUD to `renderConsoleHud` and `_applyClassicRootStyle` puts the root back for the roster and other themes. It is the bracket frame round a fixed-height screen (466px at every level): mode tabs, then station → tasks → options, with a breadcrumb. Four things it rests on:

- **It is a view and owns no rules.** A task key calls `_handleQuickAction(action, station)`; Fire › weapon › Roll Attack calls `triggerRingWeapon` (which clicks the classic weapon button, so every gate and prompt stays one copy); GM Hit / Miss calls `triggerHudHitMiss`. Prepare, Override, Reroute and the like still open their handlers' own dialogs.
- **Command's two seats are two keys.** A First Officer on the manifest (`command[1]`, read raw — `getStationOfficers` drops the null placeholder) gets a second Command key, and every task from either key carries `actingActorId`, so `_markTurnAction` and `resolveActingOfficer` credit the right officer.
- **The Systems tab is drawn natively** (`systemsView`: shield bubbles, the Reserve Power lamp and Shaken key, a cell per system with breach diamonds, ship status, repair, crew quality, warp core breach). Its keys call the same methods as the classic panels; the longer handlers live once on CombatHUD as `_hudAddBreach`, `_hudRemoveBreach`, `_hudSetShipStatus` and `_hudClearHullDecals`, which the classic Systems panel calls too. **So is the Status tab** (`statusView`): a ship's states as a grid of keys lit while in force (Weapons Armed, Shields Down, Modulated, Tractor, the defense modes, Attack Pattern, Scanned, Cover) plus department strains; a character's Stress bubbles, Protection, a condition ladder (OK / Stunned / Dying / Dead, GM-set through `_hudSetGroundCondition`), what is in force, injuries and a GM Beam Out key. Its handlers are shared with the classic `_buildStatus` the same way (`_hudReleaseTractor`, `_hudRestoreShields`, `_hudClearCondition`, `_hudConditionLabel`, `_hudGroundCondition`, `_hudClearTreated`, `_hudToggleCover`). Only GMs clear states, as in the classic panel; a player can set their own Stress. A weapon waiting on Hit / Miss shows the classic `_buildHitMiss` strip at the top of the screen.
- **A station glyph's `url()` goes on the element, not through a custom property**: a url carried in a variable resolves against the stylesheet that uses it (`styles/`), and 404s.

Checked in [tests/combat-hud-console-browser.html](tests/combat-hud-console-browser.html), served from the Foundry Data folder (it renders the real module against a stubbed CombatHUD and logs every call a key makes).

**The LCARS action ring wears the same icons** ([lcars-action-ring.js](scripts/lcars-action-ring.js)): every segment carries an icon id drawn by `hudIcon`, and a task's id comes from `taskIconId` in combat-hud-icons.js — the one task→icon map, which the console reads too. The ring-only keys (crew, ship, station, minor, major, and the per-system comms / hull) are drawn in the same file. Two layout rules: the player branches lay their keys out with `centredArcAngles` over the category band (they used to stretch across a fixed 186° arc, so two weapons became two 90° arcs), and an NPC band's inherited seams (`npcInheritedGapSegments`) only cut decorative fillers, leaving at least 6° each side — cutting keys split one button in two and left slivers. Checked in [tests/lcars-action-ring-browser.html](tests/lcars-action-ring-browser.html), every branch state against stubbed globals.

All combat button actions route through socket messages to ensure the GM executes privileged operations. Player buttons emit socket events; `main.js` handles them on the GM side.

**Who is acting.** Never pick an officer with `getStationOfficers(ship, stationId)[0]` — use `resolveActingOfficer()` / `resolveActingOfficerIndex()` from [scripts/combat/acting-officer.js](scripts/combat/acting-officer.js). Command is the only two-seat station (`COMMAND_SEATS`, Captain at index 0, First Officer at 1), so slot 0 silently credited every First Officer's Direct, Rally and Command Assist to the Captain. The resolver takes the first hint that actually mans the station — an explicit `actingActorId`, the module's initiative selection, core's turn pointer, `game.user.character`, the ring's saved active actor — and otherwise returns slot 0, so it is a no-op for the seven single-seat stations. The hint reaches it because `_runCombatEntry` ([lcars-action-ring.js](scripts/lcars-action-ring.js)) spreads `actingActorId` onto the action object and `_handleQuickAction` passes that whole object down as each handler's trailing options argument (the pattern `create-trait` already used for `creatorActorId`). `resolveTurnCombatant` takes the same hint so the Major Action pip is spent on the right officer's row. The module is a leaf by necessity: `initiative-order.js` already imports `crew-manifest.js`, so this can live in neither.

**Role abilities.** Detect them with `findRoleAbilityTalent` ([combat/combat-definitions.js](scripts/combat/combat-definitions.js)), never with `detectNamedTalent` in [npc-roller.js](scripts/npc-roller.js) — that one uses the weaker local normalizer and misses the `"Role Ability: X"` / `"X (Role Ability)"` names that sheets and the sta compendium actually use. `findFlightControllerTalent` and `findNavigatorTalent` join the Chief Engineer / Chief Medical / Chief of Security finders there.

Two rules the role abilities in the roller depend on:

- **Flight Controller's +1 Momentum is an explicit toggle, not a heuristic.** `isFlightControllerPilotTask()` now only *seeds* the `#flight-controller-bonus` checkbox; `state.flightControllerBonusSelected` is a tri-state (`null` = untouched, fall back to the heuristic) and the ticked value wins. It was the gate, which silently dropped the bonus on `"Maneuver"`, on bare character-sheet Conn rolls carrying no task label at all, and on the `impulse`/`thrusters` keys that never reach `selectedTaskKey`. The row's visibility follows the discipline live, updated both by the `#officer-disc` change listener *and* explicitly in the combat-panel task-button handler — in `sheetMode` that element is a hidden `<input>`, so dispatching `change` on it is not an option (the shared handler would parse its non-existent `selectedOptions` and zero the target display).
- **Anything that cancels a complication must feed `complicationsIgnored()`,** the sole owner of that subtraction (Navigator's 1-Momentum buy-off is its only user today). **Five** sites total complications independently: `rollComplicationTotal` plus three inline recomputations in `npc-roller.js` (player card, weapon Resolve HIT, Post & Resolve) and one in `combat-hud-core.js`. Adding a sixth subtraction instead of extending the helper will desync the card from the dialog.

Bonus Momentum has the same shape of trap: it is summed independently in `npc-roller.js` (dialog summary, chat card, player card, weapon and post-roll tracker paths), in `combat-hud-core.js`'s confirm handler, and in `_opposedSideBonusMomentum` ([opposed-task.js](scripts/opposed-task.js)) — a new bonus-Momentum talent must be added to all of them.

### Crew Manifest

[crew-manifest.js](scripts/crew-manifest.js) owns who crews a ship; [ship-crew-tab.js](scripts/ship-crew-tab.js) is the **Crew** tab on the starship and small-craft sheets, and is only a view over it. Four rules:

- **One station per officer, and `assignOfficer` / `unassignOfficer` are its only owners.** Assigning someone moves them off every other station and *replaces* a single-seat station's occupant; Command keeps two seats by index (`COMMAND_SEATS`). The manifest dialog, the Crew tab and the LCARS ring all call it. They used to disagree — the dialog allowed two stations and refused a full one, the ring moved people — so never reintroduce an inline rebuild of the manifest.
- **The ship's company is a union of three sources** (`getShipCrew`): the character's `assignedShips` flag (Assign Ships), the system's `system.assignment` equal to the ship name (trimmed, case-insensitive — exactly how the system's Ship Roster finds crew), and anyone on the manifest. Adding someone writes both of the first two, so the system's roster sees them; removing clears the flag and clears Assignment only if it still names this ship. Adding **replaces** other Assignment text (the Character Creator writes a role there), and `applyShipCrewRequest` returns the old text so the caller can say so.
- **Crew writes self-route.** They land on the *character*, which a ship's owner usually cannot update, so `addShipCrew` / `removeShipCrew` fall back to the socket action `shipCrewUpdate`, run by the active GM. Station writes land on the ship (or the token, for an unlinked ship), which only its owners edit, so they need no relay.
- **The tab never moves the system's markup.** The 2e ship sheets have no tabs of their own, so the strip is ours, placed after the toolkit's NPC Ship block (or the name header). Switching toggles `sta2e-crew-active` on `.right-column` and CSS hides the other children. The chosen tab lives on the app instance (`_sta2eShipTab`) because the sheet re-renders constantly. Membership changes land on characters and never re-render the ship sheet, so `updateActor` / `updateToken` hooks rebuild the panel in open sheets. The tab is registered after the sheet-roller hooks in `main.js` so the NPC Ship block exists when the strip is placed.

**Departments.** The ship's company has department sub-tabs (All, Command, Conn, Engineering, Security, Science, Medical). A member's department is, in order: an explicit choice stored **on the ship** (`crewDepartments` flag, same store as the manifest, so the ship's owner can set it without writing the character), the department of the station they hold, then their best discipline (`crewDepartment` / `autoDepartment` in `crew-manifest.js`). The open sub-tab lives on the app instance (`_sta2eCrewDept`), like the Ship/Crew tab.

**Combat tracker.** `addManifestOfficersToCombat` (main.js) adds a tokenless, actor-only "Officer (Station)" combatant per manifest officer. It runs when a ship joins combat (`createCombatant`) **and** whenever the ship's `crewManifest` flag changes while it is already in a combat — `updateActor` for linked ships, `updateToken` for unlinked — on the active GM only, so one hook covers all three editors. A moved officer's combatant is renamed; a **replaced officer is deliberately left in the tracker**, since deleting a combatant mid-round would disturb the sequence `initiative-order.js` keeps. Covered by [tests/crew-manifest.mjs](tests/crew-manifest.mjs).

### Squads

The optional squad rule (world setting `squadRules`, off by default), for tokens as well as for the system's single-actor Squad / Squadron traits. Minor NPCs, or NPC ships, **from the same base actor** form a squad from the toolkit arrowhead's **Squad** section ([squad-hud.js](scripts/squad-hud.js)), which stamps the token flag `squad` (a random id). The rules are [squad-data.js](scripts/squad-data.js), a leaf with **no imports**; membership, who takes part and forming are [squad.js](scripts/squad.js). Covered by [tests/squad-data.mjs](tests/squad-data.mjs), [tests/squad.mjs](tests/squad.mjs), [tests/squad-initiative.mjs](tests/squad-initiative.mjs), [tests/complication-squad.mjs](tests/complication-squad.mjs), [tests/squad-impact.mjs](tests/squad-impact.mjs), [tests/squad-card.mjs](tests/squad-card.mjs), [tests/squad-formation.mjs](tests/squad-formation.mjs) and [tests/squad-tasks.mjs](tests/squad-tasks.mjs). Twelve things it rests on:

- **`getSquadAttack(token, {weapon|weaponName, targets})` is the one answer** to "who rolls with this token and what does it add". Every member that is not down takes part — the leader's 2d20 plus one assist die per other member, so a squad of 3 rolls 4 dice before any bought die. A squadron's leader keeps its own ship assist die as on any NPC ship roll; only the leader's ship assists, and each other ship adds just its one assist die (a squadron of 3 rolls 2d20 + ship die + 2 = 5). Weapons and range are deliberately ignored (an earlier range / same-weapon filter silently cost dice). Down is `isOutOfAction`: ground stun / dying / dead / unconscious, a ship's `shipStatus` (or condition) Disabled / Destroyed (the **token's** flag only, as `CombatHUD.getShipStatus` reads it — an unlinked token's synthetic actor inherits the base actor's flags, so a status left on the sidebar actor downed every copy dropped from it), defeated in the tracker, or the `squadDefeated` flag; a downed leader makes no squad roll. The roller re-reads it in `_doRoll` (`_squadTokenId`), so a member downed while the dialog was open drops out. It falls back to the ground Squad trait. A ship's Squadron trait is left out, because `_squadronDamageBonus` already adds it in the damage breakdown. The assist dice ride in `crewAssistDice` (marked `squad`), and the Working Results card shows them as their own Squad / Squadron Assist block in the classic card and every skin (`crewAssistHeading` on the skin view, pool key `crew-assist`, which no reroll lists as eligible; covered by [tests/squad-card.mjs](tests/squad-card.mjs)) — before that the card summed them silently.
- **The bonus rides on `weaponContext.squad`**, set by `_doRoll` only when the roller's Squad assist box is ticked, and copied into the card's rollData. Every damage path reads it from there: `resolveShipAttack`'s `squad` option into `_weaponDamageBreakdown` (a token squadron replaces the trait bonus, never stacks with it), and `CombatHUD._withSquadSeverity` folding the ground bonus into the talent Severity result so the card lists it. The Combat HUD's direct Hit / Miss has no roll, so it works the squad out live. A new damage path must do one or the other.
- **The bonus is by size, not by who succeeded.** Ground: +1 Severity per two NPCs taking part. Ships: +1 Damage per ship after the leader (the user's adaptation, matching the system's Squadron count).
- **A squad roll buys one die at most.** `purchaseLimits` gives the payment slots, the reachable extra dice and the valid coin counts. `_purchaseLimitsFor` in npc-roller.js feeds it to the slot render, `_calcDiceFromSlots`, the quick-fill slider and `_validateInteractivePaymentThreshold`. A free die is not bought, so a squad with one gets two slots.

- **The attack is drawn as a volley** ([squad-volley.js](scripts/squad-volley.js)): every member in `squadMemberTokenIds` (carried on the ship and ground damage payloads from `getSquadAttack`) fires its own same-named weapon a beat apart (`volleySchedule` in squad-data.js), and the leader's shot, the only one with the shield / hull impact and repeat count, lands last. Member shots go through `fireWeapon`, which broadcasts itself, so it runs inside the existing animation calls (`_playShipAttackAnimationNow`, `_playGroundAttackAnimation`, both miss paths) and needs no socket. Area secondaries and Devastating follow-ups are not volleyed.
- **A squad has one place in the combat tracker** ([squad-initiative.js](scripts/squad-initiative.js)). `preCreateCombatant` refuses a member whose squad already has a combatant (and the second of one batch); `syncSquadCombatants(scene)`, active GM only, deletes duplicates, names the keeper "<type> Squad (n)" / "Squadron (n)" by living size, and moves it to a living member when its token is down or deleted. The keeper carries the combatant flag `squadId`, which is how it is still found once its token is gone. Hooks queue the sync (debounced per scene); forming calls it, and leaving / disbanding go through `prepareSquadLeave`, which gives the leavers their own combatants back.

- **Attacking a squad carries the hit on to more members.** A ship or ground damage row whose target is in a squad gets a picker of the other living members (`_squadHitPickerHtml`, `.sta2e-squad-hit` boxes, each with its `data-cost`: 2, or 1 with Area — `squadExtraHitCost`). The spend panel totals them (`squadExtraCostFor`, a `squadExtra` spend, returned as `squadExtraCost`) and charges on Apply; the Apply handlers write the ids into `squadExtraTokenIds` and the charge into `squadExtraPrepaid`. `_applyAreaSecondaryTargets` / `_applyGroundAreaSecondaryTargets` now run the Area spill **then** `_applySquadExtraHits`, sharing `_chargeSecondaryHits` and `_spillShipDamage` / `_spillGroundInjury`, so a ship member takes the same damage and a ground member the same Severity against its own Protection (a minor NPC is Defeated by it). A member also ticked in the Area list is hit and billed once, there.
- **A squad's complication can be cancelled by losing a member.** `_resolveComplicationDamagePenalty` takes the stored `squad` and passes `squadDefeatCandidates(squad)` (every living member but the leader, `memberTokenIds[0]`) to the COMPLICATIONS card, which offers Defeat per member (state `defeats`, one complication each, resolved outright like a malfunction). Done calls `defeatSquadMember`, which only sets the token flag `squadDefeated` — `isOutOfAction` reads it, so the member loses its die, its share of the bonus and its tracker count. **It never changes conditions or `shipStatus`**: whether a member is Stunned, Killed, Disabled or Destroyed is the GM's call with the usual tools, and those down states already count. Leaving or re-forming a squad clears the flag. A squad posts a card even with nothing else to choose, and a missed squad attack gets the task kind for the same reason (gear-damage-ui.js). Only a squad of tokens has members to lose; the single-actor trait does not.
- **Extended tasks add Impact the same way.** `_doRoll` records every squad roll as `state.squadRoll` (attack or not; `weaponContext.squad` is the same object), copied into the card's rollData. `handleExtendedTaskRollResult` passes it as `result.squad`, and `extendedTalentImpactBenefits` adds `squadImpactBonus(size)` — +1 per two members for ground squads **and squadrons** (the user's choice: only squadron *damage* counts per ship) — with a Squad / Squadron line on the result card.
- **A squadron moves as one.** `runImpulseEngageCard` / `runWarpEngageCard` ([ship-card-movement.js](scripts/combat/ship-card-movement.js)) wrap the real runners in `_withSquadFollowers`: whichever member flies, every other living member makes its own Impulse arc or Warp jump to the mover's destination plus its current offset (`squadFollowPlan` in squad-data.js), `FOLLOW_STEP_MS` apart, so the formation holds. Followers fly with `follower: true`, which mutes the duplicate Impulse sound. It lives in the runners because they are the one place every caller (Combat HUD, socket relay, Token HUD) passes through; ordinary drags do not move the squad. **Warp Flee** (`runWarpFleeCard`) does the same: every living member jumps out from where it stands to its own nearest edge, followers silent.
- **Other tasks are taken by the whole squad** ([squad-tasks.js](scripts/squad-tasks.js), covered by [tests/squad-tasks.mjs](tests/squad-tasks.mjs)), in two shapes:
  - **Shared state is a flag mirror, not a call-site change.** One `updateToken` hook on the active GM copies the flags in `SQUAD_SHARED_FLAGS` (squad-data.js: Targeting Solution with its picked benefit, Calibrate Weapons / Sensors, `weaponsArmed`, `defenseMode` + `defenseModeSetBy`, the six `reroutedPower_*`) and the conditions in `SQUAD_SHARED_CONDITIONS` (Attack Pattern only; a member's own Stun or Disabled never travels) from the member that changed to every other member, downed ones included; `squadSharedSync` works out each member's update. Because it watches the flags, every path that sets **or spends** one — the HUD, the roller's three direct `unsetFlag("calibrateWeapons")` calls, the opposed pipeline, a badge — keeps the squad in step: the benefit is there for whichever member leads the next roll, and spending it clears it everywhere. Mirrored writes carry `sta2eSquadMirror` and are ignored by the hook. A new "next task" benefit flag must be added to `SQUAD_SHARED_FLAGS`; a per-ship one (`modulatedShields`, `shieldsLowered`, `shipStatus`) must not be. `setDefenseMode` falls back to the squad's combatant for `defenseModeSetBy`, so the mode still expires on the squad's turn.
  - **Fan-out** for what also draws something or changes each ship's own track, through `squadPeerTokens` / `runForSquad`: cloak and decloak (inside `applyCloakEngage` / `applyCloakDeactivateForOfficer`, so all three entry points get it; followers silent, one card naming them; Reserve Power paid once by the caller), the Evasive Action / Defensive Fire / Attack Pattern VFX, Modulate Shields (each ship's own, skipped at 0 shields), Prepare's Lower / Raise Shields (`_prepareSquadShields`), ground Prone, and Guard Self (each member gets `guardActive` with `expiresForSquadId`, which the expiry hook in main.js matches on the squad's turn).
  - Scan for Weakness made by one member serves any member's attack (`getScanForWeaknessStateForAttacker` falls back to a squad-mate's scan).
  - **Regenerate Shields is shared out, lowest first.** One roll's restore (base plus 2 per Momentum / Threat spent) goes to the ship with the lowest current shields, filling it to its maximum, then spills to the next lowest (`squadShieldPlan` in squad-data.js: ties go to the ship missing more, then the one that rolled; full ships and lowered shields take nothing; what is left once all are full is wasted). It is done in the card's Apply handler (`_applySquadShieldRegen`), the one place all three roll paths meet; a lone ship keeps the old single-ship path. Reserve Power is spent by the ship that rolled.
  - **Not shared, deliberately:** Damage Control, Regain Power (each ship's own repairs and power), and the one-actor tasks — Ram, Tractor Beam, Transport, Reveal, Sensor Sweep, Launch Probe, Create Trait, Rally, Direct, Assist.
  - **Hovering a member outlines the rest of its squad** ([squad-hover.js](scripts/squad-hover.js), covered by [tests/squad-hover.mjs](tests/squad-hover.mjs)), in the client setting `squadHoverColor` (lime by default, clear of the four disposition colours), switched by the client setting `squadHoverHighlight`. Local to each client, nothing written. It follows the hover style: with `tokenSelectGlow` on, a GlowFilter appended to each member's mesh (removed by identity, token-select-glow.js's etiquette); otherwise a core-style rectangle as a child of the Token, `eventMode: "none"`. Members this client cannot see are skipped, so a cloaked ship is not given away; downed members are still outlined. A redraw of any outlined token drops the whole set rather than keep dead references.
- **Formations are one GM button each** in the Squad section (Wedge, V, Line Abreast, Column, Echelon, Surround Target). The plan is [squad-formation.js](scripts/squad-formation.js) (`planSquadFormation`; imports only `spawn-patterns.js`, whose `calcSpawnOffsets` is the spawner's own formation geometry): the first living member (the HUD's token when it is up) stays where it is and keeps its facing, the formation is laid off that heading with the lead slot on it, spacing is 1.3× the biggest member, and each other member takes the nearest free slot. Surround rings the user's **single** Foundry target with everyone, leader included, facing in, clear of the target and wide enough that neighbours never overlap. `_applyFormation` in squad-hud.js moves them in three waited-out updates: ships turn onto their line of travel, everyone glides there, then ships turn to their slot's facing — move and turn sent together, Foundry ran the turn over the glide's short animation and ships snapped round at the start. Only ships turn, and not under Scene Warp's heading lock. Positions are not grid-snapped.
- **A squad can be preset in the spawn window.** A queue row's **Squad** / **Sqdn** key (see Spawn Window) makes that row's copies one squad as they are created — the token flag written straight into the creation data, one fresh id per row per spawn, since a squad must come from one base actor.

### TOS Sheet Overlay

Under `tos-panel`, with the world setting `themeCharacterSheet` on, the five 2e
sheets (character, NPC, supporting, starship, small craft) take the TOS Console
Viewer look of the task card: gunmetal housing, CRT readouts, backlit keys, lamps.
[tos-sheet-theme.js](scripts/tos-sheet-theme.js) (a leaf) stamps the template root
with `.sta2e-tos-sheet` and `data-sta2e-sheet="<kind>"` from each sheet class's
render hook; [styles/tos-sheet.css](styles/tos-sheet.css) does the rest. The design
source is `docs/tos-sheet-mockup.html`. Four things it rests on:

- **An overlay, never a template.** Nothing in the system's markup is moved or
  wrapped, so every `data-action` and the track renderer keep working. The panels
  are the template's own columns, the CRT screens its own blocks, and the header
  strip, viewer caption and lamps are pseudo-elements.
- **`_applySheetTheme` skips a tagged sheet** (`:not(.sta2e-tos-sheet)` beside the
  own-palette exclusion). Its rules are all `!important` and would otherwise fight
  the overlay, which has none. It also calls `refreshTosSheets()` first, so a theme
  or setting change re-tags open sheets.
- **The kind stamp exists because CSS cannot tell the sheets apart.** NPC,
  supporting and player characters are all actor type `character` on the same
  `.character-sheet` root, and the NPC's Personal Threat track reuses `box stress`.
- **The root is a class plus an attribute**, so every nested rule outranks sta.css's
  `.character-sheet .x` on specificity. Core's `.hidden { display: none !important }`
  sits in a cascade layer and still wins, so the overlay may set `display` freely.
  Inputs are underlined with box-shadows, since sta.css forces some border colours
  with `!important`. Breach counts turn red through `.breaches:not([value="0"])`,
  which works because the template writes the count as the value attribute.

**Per-actor Sheet Skin.** The system's Colour Palette dialog gets a **Sheet Skin**
select (`_injectSkinSelect`, on `renderDialogV2`), saved with the dialog's own Save
as the actor flag `sheetSkin`: blank = Auto (the theme + `themeCharacterSheet` +
palette rule above), `system` = the system sheet and its palette under any theme
(main.js's `sta2e-own-palette` tag reads it via `sheetSkinOf`, so the LCARS recolour
stays off), or an era theme id, which puts that overlay on the sheet regardless of
theme, switch or palette. The LCARS themes (`LCARS_SHEET_SKINS`: TNG, First Contact,
Starfleet Blue) have no overlay, so choosing one stamps `data-sta2e-lcars="<id>"` on the
sheet root instead; `_applySheetTheme` writes one scoped copy of the recolour per LCARS
theme (built under `withLcTheme`) and keeps the campaign-theme copy off those sheets. The dialog carries no actor reference, so a capture-phase
click listener on the sheet's `.colourpalette` key records the actor (valid for 5 s)
just before the system opens it. **Auto also means faction:** with the world setting
`factionSheetSkins` (on by default) a Klingon or Romulan actor — `species` anywhere, or a
name, trait-text entry or trait item that *starts* with the faction ("Klingon", "Klingon
Starship", "Half-Klingon"; never "Friend to the Klingons") — wears that
skin, unless it picked its own palette (sheet only) or chose `system`.

**The skin follows the actor into its dice roller and cards.** `actorSkinTheme(actor)`
(tos-sheet-theme.js) is the one answer to "which era does this actor wear". Every skin
reads the theme through `getActiveLcThemeKey`, so lcars-theme.js carries a **scoped
override stack**: `pushLcThemeOverride` / `withLcTheme` / `withBaseLcTheme`, and
`getCampaignLcThemeKey` for the theme beneath it. Four rules:

- `openNpcRoller` pushes the actor's (else the officer's) skin and **holds it until the
  roller closes**, because its handlers write themed markup long after the build. Cards
  posted while it is open (the task card, a weapon's damage cards) take the skin.
- `rollData.skinTheme` carries it into the card: `buildPlayerRollCardHtml` wraps itself
  in `withLcTheme(rollData.skinTheme)`, and every rebuild spreads the old rollData, so
  rerolls, assists and the confirm keep the skin on every client. A new rebuild must
  spread rollData too, or pass `skinTheme` on.
- The task card's `renderChatMessageHTML` hook in combat-hud-core.js runs under the
  card's `skinTheme`. Click handlers it attaches run later, outside the scope.
- **Persistent surfaces must render under `withBaseLcTheme`**, or a roller held open
  repaints them: main.js wraps `CombatHUD#_build`, `LcarsActionRing#_render`,
  `ToolkitWidget#_build` and `_applySheetTheme`, and the sheet tagger reads
  `getCampaignLcThemeKey`. Partial refreshes inside those widgets are not wrapped.

**The TMP overlay** is the same machinery for `tmp-console`: the tagger stamps
`.sta2e-tmp-sheet` instead (`ERA_CLASSES` in tos-sheet-theme.js; it toggles every era
class, so a theme change moves an open sheet across), `_applySheetTheme` skips it too,
and [styles/tmp-sheet.css](styles/tmp-sheet.css) follows tos-sheet.css rule for rule
in the TMP task card's look: grey duty panels with a header plate, black monitors for
the statistics, dark amber-type windows for anything typed, lens keys, and the fonts
task-card-tmp.css declares. The design source is `docs/tmp-sheet-mockup.html`. Checked
by rendering the system's real `*2e.hbs` templates with Foundry's Handlebars, which
turned up one trap the TOS file shares: sta.css gives several blocks `width: 100%` as
a **content box** (list headers, `.buttons`, `.text-entry`, the supporting
improvement rows), so any padding the overlay adds pushes them past their column.
tmp-sheet.css sets `box-sizing: border-box` (or `width: auto`) on each.

**The ENT overlay** is the same machinery again for `ent-panel`: the tagger stamps
`.sta2e-ent-sheet`, `_applySheetTheme` skips it, and [styles/ent-sheet.css](styles/ent-sheet.css)
follows tmp-sheet.css rule for rule in the look of the ENT task and chat cards (`.tec`):
navy glass with corner brackets, the record title on a rule with three ticks and a cut
tab, underlined text fields, tracks as segmented readout bars, square indicators (radios
are diamonds) that fill yellow, and tab keys with a coloured edge. The design source is
`docs/ent-sheet-mockup.html`. Two things differ from the card, both forced by "never
wrap the system's markup": a panel has no inner box for the card's clipped-twice
chamfer, so it keeps a plain outline and the **corner brackets are background layers**
(`--ent-brk`), leaving both pseudo-elements free; and the header is the record column's
`::before` (title on a rule) plus its `::after` (the ticks as background stops, the tab's
slanted edge as a gradient angle, the tab text — Crew / NPC / Sup / Vessel / Aux — as
content). Checked against the real `*2e.hbs` templates the same way.

**The Klingon overlay** is the same machinery for `klingon`: the tagger stamps
`.sta2e-kli-sheet`, `_applySheetTheme` skips it, and [styles/klingon-sheet.css](styles/klingon-sheet.css)
follows ent-sheet.css rule for rule in the look of the Klingon task and chat cards
(`.tkc`): the columns are red housing, and everything that reads out — the
attribute / discipline / system / department blocks, every item list, the portrait,
the notes, the four ship stats — is a green-black phosphor scope. Typed fields are
thin scope strips, tracks are rows of hexagonal cells (capped at 28px so a 3-step
track stays hexagons), checkboxes and radios are hexagonal cells that light gold, the
record header ends in the inverted-triangle lamp, and keys and tabs are backlit
plates whose slant **alternates /===\ \===/** by `:nth-child`, each pulled back over
its neighbour (`--kli-seam`) so they interlock. The design source is
`docs/klingon-sheet-mockup.html`. Three traps it hit:

- **A custom property holding `var(--k)` resolves where it is defined.** The plate
  gradient lived on the root as `--kli-plate-fill`, where `--k` is unset, so every
  key drew no fill; the gradient is now written in the key rule itself.
- **A `clip-path` cuts off borders and box-shadows**, so an outlined hexagon is a rim
  fill under an inset `::before`, and the scope's corner triangles are background
  layers (`--kli-marks`), leaving the pseudo-elements free for captions and headers.
- **Radios group by form.** The check renders the real templates with Foundry's
  Handlebars into one page served beside Foundry's own `foundry2.css` and `sta.css`;
  without a `<form>` round each sheet the NPC and supporting `system.npcType` radios
  shared a group and unchecked each other.

**The Romulan overlay** is the same machinery for `romulan`: the tagger stamps
`.sta2e-rom-sheet`, `_applySheetTheme` skips it, and [styles/romulan-sheet.css](styles/romulan-sheet.css)
follows klingon-sheet.css rule for rule in the look of the Romulan task and chat cards
(`.trw`, Raptor Wing): the gridded black, panels as darker fields with a hairline on
three sides, every readout block, list, the notes and the portrait as the card's black
hex wells ruled top and bottom, the four ship stats as its chamfered cells, tracks as rows
of **numbered diamonds** (the card's Successes meter, kept square by `aspect-ratio` so a
20-step Reputation shrinks them evenly), checkboxes and radios as diamonds that light
jade, and keys and tabs as edged hex keys. The record column wears the card's whole head —
two swept wings round the underlined title, the code on a diamond line under it — and
every other block title takes the diamond line alone. The design source is
`docs/romulan-sheet-mockup.html`. Three things it rests on:

- **The wings are SVG backgrounds, not a clip-path.** The record title's text and its
  underline live in the same `::before`; a clip-path would cut the title away. So the
  wings are two data-URI polygons in the fixed frame green (the sheets never recolour
  their frame), sized `calc(50% - var(--rom-gap) / 2)`, and `--rom-gap` — the title's
  span — is set per kind, since each record has its own title length. The code
  (`◆ Crew ◆`, `◆ NPC ◆`…) is the `::after`, in the kind's `--rom-lamp`.
- **A track box is a rim fill under an inset `::before`.** The diamond is a clip-path,
  which cuts off a border, so the outline is the box's own fill and the glass a second
  diamond behind the number (`isolation: isolate` keeps its `z-index: -1` inside the
  box). The renderer writes an inline `width: calc(100% / N)`; the flex-basis beats it.
- **The portrait's chamfered rim is the `<img>`'s padding**, not a clip-path on
  `.image-field`, which would cut off the caption hung below it.

Checked the same way: the real `*2e.hbs` templates rendered with Foundry's Handlebars and
the system's `en.json`, served beside `foundry2.css` and `sta.css`, tracks filled as
`sta-actors.mjs` does, with no element left outside its column. That check is what moved
the roll keys to `minmax(0, 1fr)` columns: a nowrap "Reputation Roll" widened its track
past the 184px column.

### TMP Monitor Theme

A second TMP theme, `tmp-monitor` ("TMP Monitor"), beside TMP Console: the later
films' monitor graphics (Concept B in `docs/tmp-card-mockups.html`) — every widget
one black screen with a vector grid, scanlines, a cyan border with rounded outer
corners and a square interior, Microgramma captions and outlined keys. It is picked
like any theme (campaign manager, `hudTheme`); the TMP era still defaults to TMP
Console. Its tokens equal `tmp-console`'s, and `isTmpTheme()` / `TMP_THEME_KEYS`
in lcars-theme.js are what "is this TMP?" checks should use.

**It owns no markup.** The calendar, the task card, the chat frame and the sheets all
render TMP Console's markup plus one modifier, and a stylesheet repaints it:

| surface | modifier, added by | repainted in |
|---|---|---|
| Stardate HUD | `.sta2e-tmp--monitor` — stardate-hud.js `tmpRootClass` | styles/tmp-monitor.css |
| Task card | `.sta2e-task-card--tmpmon` — task-card-tmp.js | styles/tmp-monitor.css |
| Chat frame | `.sta2e-chat-card--tmpmon` — chat-card-frame.js `tmpChatCard` | styles/tmp-monitor.css |
| Dice roller | `.sta2e-task-card--tmpmon` — roller-skin.js `tmpFrame` | styles/tmp-monitor.css + styles/roller-tmp.css |
| Sheets | `.sta2e-tmp-sheet--monitor` beside `.sta2e-tmp-sheet` — tos-sheet-theme.js `ERA_CLASSES` | styles/tmp-monitor-sheet.css |

So the monitor inherits every fix the TMP files carry (the sheet content-box traps,
the row-control flash, the meter label columns) and a fix there lands in both. Each
monitor rule is one selector component deeper than its TMP counterpart, so it wins
on specificity, not load order. Two things differ in the renderers themselves: the
task card and chat frame put a code tab and tick marks in the header (the card's
code is `T-<target>` while working, `OK` / `NEG` / `AST`), and task-card keys take
`monitorStyle` — outlined or filled with an **inline `border-color`**, because an
armed key's yellow border is written by `_armCardSelection`. Monitor keys are
numbered by a CSS counter, not markup. Widgets this theme does not restyle (alert
widget, spawn window, Task Maker, opposed task, player bar) take TMP Console's rules,
which list `tmp-monitor` beside `tmp-console`. Covered by
[tests/tmp-monitor-cards.mjs](tests/tmp-monitor-cards.mjs) (`--preview` includes the
calendar bar).

### Token HUD

**One control, not four.** [token-toolkit-hud.js](scripts/token-toolkit-hud.js) is
the module's sole `renderTokenHUD` hook: a single arrowhead button that opens a
drill-down menu. It replaced four separate controls that each owned a hook, a
control and a flyout — the ship command arrowhead, the weapon crosshair, the Q
sparkle-hand, and an inline meteor button in `main.js`. On a starship that was
four icons stacked under Foundry's own controls.

**Navigation is the rebuild-in-place idiom the rich palettes already used, with
one extra piece of state — which section is open.** A level change builds a fresh
palette from `{sectionId, state}`, inherits the old one's `style.top` and
`replaceWith`es it, so the panel never jumps. There is only ever one panel on
screen, which is why `toggleHudFlyout`'s "one flyout per column" sweep — the one
real hazard for a nested menu — can never bite.

A section is a **descriptor, not a hook**. Two shapes:

```js
branch: { id, label, icon, tooltip?, available(token),
          initialState?(host), build(host, state) -> Element[] }
leaf:   { id, label, icon, tooltip?, leaf: true, available(token), run(host) }
```

`host` is `{app, token, control, palette, rebuild(next), back()}`. Each feature
file's old `rebuild()` closure maps onto `host.rebuild()` one for one, which is
why the conversion touched no row body. Four things it rests on:

- **`build()` returns rows, never a flyout.** The host owns the container, the
  `data-section` stamp and both connection guards. A section that builds its own
  `buildHudFlyout` would nest a panel inside a panel.
- **`buildHudItem` lives in [token-hud-util.js](scripts/token-hud-util.js), not in
  the host.** The host imports the sections, so a row builder exported from it
  would close a cycle. That util is the leaf, and it is also why the three
  byte-identical local copies of the row builder are now one.
- **The VFX leaf reaches its editor through `game.sta2eToolkit.openObjectVfxEditor`,
  not an `import`** — the same precedent the Weapons section sets for the Combat
  HUD, and it keeps the host out of `ship-vfx-anchors.js`'s import graph.
- **The control is not drawn when no section is available**, so the arrowhead
  never opens an empty menu.

Colour is deliberately static LCARS orange. The Token HUD sits outside the themed
`LC` token system and no HUD injection in this module themes itself — do not pull
`lcars-theme.js` in here. Shape lives in
[styles/token-hud-flyout.css](styles/token-hud-flyout.css) (container, rows, the
`.section` / `.leaf` / `.back` variants) and the control's art in
[styles/token-toolkit-hud.css](styles/token-toolkit-hud.css). The weapon grid
sizes itself off `.sta2e-hud-flyout[data-section="weapons"]` — that attribute is
what replaces the per-feature flyout class each section used to own.

**The one deliberate exception is Appearance**, which has its own theatre-masks
control ([appearance-hud.js](scripts/appearance-hud.js)) rather than a section
under the arrowhead: players use it on their own tokens, and the arrowhead is a
GM-only menu. It reuses `token-hud-util.js` and the same rebuild-in-place idiom,
and sits in the same column, so `toggleHudFlyout`'s sweep keeps only one of the
two panels open.

### Appearances

The toolkit's replacement for Token Variant Art and Visage: per-actor **looks**
(token art + portrait pairs), a random look on placement, a Token HUD switcher,
and **automatic looks** driven by worn gear or a condition. Five files:
[appearance-data.js](scripts/appearance-data.js) (the rules — a leaf with **no
imports**, covered by [tests/appearance-data.mjs](tests/appearance-data.mjs)),
[appearance.js](scripts/appearance.js) (hooks and writes),
[appearance-manager.js](scripts/appearance-manager.js) (the GM editor, from a
header control on every STA sheet; Looks and Automatic Looks tabs, a card
gallery beside a live editor stage after Visage's layout),
[appearance-hud.js](scripts/appearance-hud.js) (its own Token HUD button)
and [appearance-sheet.js](scripts/appearance-sheet.js) (the Wear toggle on
armour/gear rows). [art-browser.js](scripts/art-browser.js) is the searchable
picker.

- **Nothing browses a folder at spawn time.** A look is picked from the stored
  list, synchronously. The old wildcard roll browsed per spawn and `Klingon*`
  matched `Klingon_portrait.webp`, which is how a beam-in put a portrait on the
  map. `buildSpawnTokenData` applies the look and stamps `appearanceState`;
  the `preCreateToken` roll (sidebar drags) stands aside for any token that
  already has it. The transporter and Q loops skip their own wildcard re-roll
  for an Appearances actor (`usesAppearances`) — without that guard they painted
  a wildcard image straight over the look. Beam-out records `captureAppearance`
  in the buffer entry, so a restore brings back the same face **and** portrait.
- **State lives on the token for an unlinked token and on the ACTOR for a
  linked one** (`appearanceState: {lookId, ruleLookId, baseline}`), because a
  linked character's portrait is shared — two tokens of one PC must agree on
  whether the suit is on. The portrait goes to `delta.img` (unlinked) or
  `actor.img` (linked).
- **A linked character's original is its Prototype Token** (`_prototypeArt` in appearance.js), not whatever its placed token shows: core never updates placed tokens when the prototype changes, so a baseline captured from the map restored the OLD art after the original was changed. `_settle` captures a linked baseline from the prototype and rewrites an existing one's token/scale/ring from it (portrait and name stay as captured), and an `updateActor` hook on `prototypeToken` (active GM) moves undressed linked tokens to the new art. A wildcard prototype is skipped. Unlinked tokens keep the old rule.
- **The baseline is "original art".** Captured the first time the art leaves
  its original state, dropped when it returns, so taking a suit off restores
  what was there even with no look made for it. A rule overrides the chosen
  look (`lookId`) without replacing it; the pick shows once the rule clears.
- **Worn is the item flag `worn`, not the system's `ArmorData.equipped`** — that
  defaults to `true`, no sheet shows it and nothing reads it, so carried armour
  would always count. Item rules match by trimmed, case-insensitive **name**.
  The world setting `armorProtectionWornOnly` (off by default) makes damage
  read the same flag: `CombatHUD._getTargetProtection`, the single place every
  ground damage path sums armour, then skips armour not marked worn — for every
  actor, NPCs included.
- **A worn flashlight lights its token** ([wearable-light.js](scripts/wearable-light.js),
  covered by [tests/wearable-light.mjs](tests/wearable-light.mjs)). Items match the
  world setting `flashlightItems` by name; range, arc (120° default) and colour are
  the `flashlight*` settings. It is core's token `light` with an `angle`, which core
  centres on `document.rotation`, so the cone follows the facing with no renderer
  and no socket. The token's own light is saved in the flag `lightBaseline` and put
  back when the flashlight comes off, breaks (gear-damage) or is deleted. A linked
  character is lit on **every scene**; `preCreateToken` lights a new token (or
  restores one copied from a lit token). Writes run on the active GM; `setWorn`
  forces them locally when no GM is connected.
- **Rules re-evaluate on the active GM only**, off `create/update/deleteActiveEffect`,
  `updateToken` (toolkit `conditions`/`defenseMode`), `updateItem` (worn or name),
  `create/deleteItem` and library edits. `settle()` is the single writer and is
  serialised per figure. With no GM connected, `setWorn` settles locally.
- **Composition is a stack of layers: condition rule → gear rule → mimic →
  chosen look → baseline.** `matchRules` takes the first matching rule *of each
  kind*, so a condition always shows over the gear rather than whichever is
  listed first hiding the other (an EV suit used to mask Unconscious). Use it,
  not `matchRule`, which is first-match-overall and kept for the tests.
  Each slot (art, portrait, scale, ring, token name) comes from the first layer
  that sets it. A look's `tokenName` renames the **token only** — the actor and
  its sheet keep their name — and the baseline remembers the token's own name so
  Original (or a look without one) puts it back. At creation the baseline only
  records a name when the look sets one, so restoring never undoes the wildcard
  namer, which renames a token *after* it is created.
- **A look (and the Original, `baseVersions`) may carry its own version of a
  rule** (`versions: [{kind, match, token, portrait}]`, matched by `ruleKey`, so
  reordering rules keeps them attached). When the matched rule has one on the
  worn look — on the Original when no look and no mimic is on — it takes the
  rule look's place in the rule layer. An empty slot falls back to the rule's
  look; scale, ring and token name come from the layers beneath, since a version
  is drawn for its own look's framing — except a token made in the Token Maker
  (the version's wand key, sourced from the version's portrait and opened on the
  look's ring), which keeps the maker's `ring` and `maker` recipe with its art so
  a baked frame never sits inside the look's dynamic ring; and its portrait shows even when the rule
  leaves portraits alone. The rule's look stays required: it is the fallback for
  every look without a version. State stores `ruleKey` beside `ruleLookId`
  because two rules may share one look and still carry different versions —
  `_ruleFor` re-finds the rule by it when a token is created. **Under gear, a
  condition's version comes from the gear's look** (the EV suit look's own
  Unconscious version), falling back to the condition's look; the gear's own
  version still comes from the chosen look. `gearKey` in state names the gear
  under the condition, read back by `_gearFor`.
- **Mimic (`applyMimic` / `endMimic`) is the changeling trick:** `captureMimic`
  copies another token as drawn right now — art, scale, ring, the portrait its
  sheet shows (`delta.img` for an unlinked one) and its token name — into
  `appearanceState.mimic`. It sits under rules (a killed changeling still shows
  its Fallen look) and over the chosen look, and picking any look or Original
  ends it. **Starting one is gated** by the world settings `mimicAccess` (`trait`
  default / `anyone` / `gm`) and `mimicTraits`: `canUseMimic` reads the token's own
  actor (synthetic for unlinked), and `mayMimic` matches trait items or the
  `system.traits` text by whole word. GMs always may; *ending* one is never
  gated. The check runs in the HUD, in `applyMimic`, and again on the active GM
  for a relayed request — against the requesting user, not the GM. It needs no
  library, which is why the HUD button is also offered to
  a player whose token may mimic; the HUD's Mimic key copies the user's single Foundry target. The
  relay carries the mimic payload, so a player can disguise a token they own but
  cannot write.
- **A mimic can be stored as a look** (`storeMimicForm`, the HUD's Store This
  Form): `storeMimicInLibrary` copies it into the base actor's library, named
  after the token it came from, and skips an exact duplicate. Stored looks carry
  `mimicked: true` and are left out of every random pick (`pickLook` and the
  HUD's Random Look), so a changeling NPC with randomize on never spawns wearing
  a face it copied. Same mimic gate as starting one; a user who can't update
  the base actor is relayed (`op: "storeMimic"`), and the active GM re-checks
  the rule against the requester and reads the mimic from the token itself.
- **A new token is dressed by composition, not by copying fields.**
  `applyCreationAppearance` runs the same `composeAppearance` the live tokens
  use and writes the whole visual (art, scale, ring, portrait, **token name**):
  for a restored transporter / Q pattern from its captured state, for a linked
  figure from its actor's state. That is what carries a mimic across scenes and
  through a beam — the old path restored only the art and portrait, so a
  disguise rematerialised under the actor's real name. Both creation paths
  (`preCreateToken`, `buildSpawnTokenData`) admit an actor with no looks when
  its state is dressed (`stateIsDressed`), because a mimic needs no library. The
  composed name overrides the buffer's display name, which is the actor's.
- **The Original is editable in the manager** — a card first in the gallery
  (`BASE_ID`), a look-shaped working copy of the prototype token (art, scale,
  ring) and the portrait, so every stage handler and the Token Maker work on it
  unchanged; its maker recipe is the library's `baseMaker`. A linked character
  in a look keeps its original portrait in the state baseline, not `actor.img`,
  so the portrait is read from and written to there. On Save,
  `_followPlacedTokens` runs **before** the library write (whose re-evaluation
  would otherwise race it): `rebaseVisual` moves a slot only where a placed
  token still holds the old original, and rewrites a dressed token's baseline
  by flat paths. A ring is compared without its art, since core stores the art
  as the ring's subject.
- **WebP conversion** ([webp-convert.js](scripts/webp-convert.js)) swaps
  PNG/JPEG token and portrait paths in the working copy for a copy saved beside
  them (Save applies it). A copy that is not smaller is skipped, and the
  original file is never deleted — Foundry has no API for it.
- **Read Visage's flag from `_source`, not `getFlag`** — `getFlag` throws for an
  inactive module's scope, which is exactly when Import from Visage is used.
- **A look may carry a dynamic ring** (`look.ring`, null = leave the token's ring
  alone; the Token Maker's baked output stores `{enabled: false}` so a painted
  frame is never doubled). The baseline captures the token's ring too, so
  Original Art switches a ring back off. `ringUpdates` always writes
  `ring.subject.texture` for an enabled ring — core then treats the subject as
  explicit and skips its fit-mode shrinking (`TokenRing`), which the maker's
  subject sizing depends on.

#### Token Maker

[token-maker.js](scripts/token-maker.js) (window) and
[token-maker-compose.js](scripts/token-maker-compose.js) (maths, a leaf, covered by
[tests/token-maker.mjs](tests/token-maker.mjs)): portrait → masked token, opened
from the wand key on the manager's token stage. Four things it rests on:

- **Compositing order:** background (clipped to the shape) → subject ∩ shape −
  erase → frame → subject ∩ restore − erase − shape. The last layer is what lets
  Restore strokes pop out over a ring. In dynamic mode Foundry draws the ring
  *under* the subject (core's ring shader blends the token over it), so the export
  is the two subject layers only and the subject is sized to end inside the colour
  band (~0.66 of the token).
- **Erase/restore masks live in SOURCE space**, mapped through the inverse of
  `subjectMatrix`, so re-framing after masking keeps them on the hair they were
  painted over. They are saved as one PNG beside the token (restore in R, erase in
  G) and reloaded from `maker.maskPath`.
- **Saves go next to the portrait** as `<stem>_token.webp`, a fresh `-2`, `-3`
  name each time so no client shows a cached copy; core/system/module paths and
  refused uploads fall back to `worlds/<world>/sta2e-tokens/`. The stem drops
  the portrait's own "Portrait" word (`Kira_Portrait` → `Kira_token`); a name
  the GM types is kept as typed.
- **Image ring mode has built-in baked frames** ([token-frames.js](scripts/token-frames.js)):
  Solid, Double, Starfield, Metal, Stone, Marble, Federation Citizen,
  LCARS, Duty Uniform, Klingon Carved Stone, Romulan Crescent, Cardassian Ridges, Borg
  Plating, Holodeck Grid, Command Braid, Bajoran Beads, Gold-Pressed Latinum, Klingon Trefoil
  and Bat'leth, drawn at the
  output size in one colour
  (`frameStyle` / `frameColor`; bevel shades are derived from it) and painted
  into the token — so unlike a dynamic ring, each token can wear its own frame
  and colour. `frameStyle: "custom"` uses `ringImage` instead; a recipe saved
  before built-ins existed (no `frameStyle`, has `ringImage`) loads as custom.
  Stone and Marble are procedural (seeded value-noise fBm in coordinates
  normalised to the token size, so the grain matches at every size), and every
  frame is drawn once per size/style/colour onto a cached layer — the preview
  redraws on each pointer move, and the texture costs ~13 ms to build.
  Each frame declares its `opening` (the maker fits the mask to it) and its
  `pips` / `emblem` placement, as the dynamic rings' spritesheets do. The
  Klingon frame's edges are seeded polygons (`_jaggedRing`, straight chords
  looked up by angle, each cut lit by its own normal); its **inner edge may
  only bite inward past the opening** — outward it would leave a gap between
  portrait and stone. The Romulan crescent lies *over* the portrait's edge
  (opening 0.905) rather than in a gap of its own, which would leave a dead
  black band round the bottom.
- **Every render replaces the canvas**, so its pointer handlers are attached in
  `_onRender`; panel handlers are delegated once in `_onFirstRender`. Mode rows are
  shown by `data-tool` / `data-ring-mode` / `data-fill-mode` on the root.

**Toolkit dynamic rings** ([starfleet-ring.js](scripts/starfleet-ring.js)):
the **Starfleet Metal Ring** (id `sta2eStarfleetDelta`, kept from when it carried
a delta) and the **Starfield Ring**, registered on
`initializeDynamicTokenRingConfig` (fired once after `setup`; `addConfig` throws
afterwards). An LCARS style and two commbadge rings were tried and retired; the
retired commbadge ids are moved to the Starfield Ring by the active GM on
`ready` (`RETIRED_RINGS`), since core silently falls back to steel for an
unknown id. The art in `assets/rings/` is generated by
[tools/starfleet-ring-atlas.js](tools/starfleet-ring-atlas.js) in a browser and
committed — that file documents how core tints a ring (colour × red channel
inside the band, art as drawn outside it, background overlay-blended). **Core
uses one ring configuration per world** (`core.dynamicTokenRing`, requires
reload), so choosing one restyles every dynamic ring — which is why **no ring
carries a badge**: anything per token is stamped by the Token Maker.

Three things the rings rest on, all easy to break:

- **The Starfield Ring tints through mask frames** (`token-ring-<size>-msk`).
  With a mask core zeroes the colour band and lays colour × the mask's red
  channel over the art wherever the mask is drawn — the only way to tint *two*
  separate rings while the starfield between them stays as drawn. The ring
  frames also carry `ringColor` / `backgroundColor`, core's per-frame defaults,
  so an untinted token shows red.
- **Spritesheet `config` keys of the toolkit's own** (core ignores them):
  `subjectRadius`, where the Token Maker sizes the portrait; `pips`
  (`{dist, scale}`) and `emblem` (`{dist, r}`), where the rank plate and the
  emblem disc sit on that ring; and `cutouts`, discs removed from both subject
  layers (supported, currently unused). Add any of them to a new ring and the
  maker follows it.
- **A ring's opening must be at Foundry's 0.6667, not wherever the art looks
  good.** Core assumes a ring's subject fills 0.6667 of the token
  (`TokenRing#defaultSubjectThickness`) and fits tokens against that. The first
  commbadge rings opened at 0.812 — 1.22× — and the portrait visibly spilled over
  the ring in Foundry while looking right in the maker's preview. The Starfield
  Ring opens at 0.6667 with the outer edge at 0.817, and each ring frame declares
  `ringThickness` (0.15, outer − opening) so core's grid fit mode scales the ring
  to the grid square. Any new ring style needs the same.

**Rank pips and emblems are stamped by the Token Maker, never drawn in the
ring** — a world has one ring design, so ring art cannot vary by rank or by
faction.
- `rankInsignia` parses the actor's free-text `system.rank` into one of four kinds —
  officer pips (plus Chief Warrant Officer as one hollow pip), a flag officer's
  gold-framed bar (Commodore/Rear Admiral LH 1 … Fleet Admiral 5), an enlisted
  arrow tab (PO3–PO1 chevrons, Chief/Senior/Master Chief add dots) or cadet bars.
  Flag and enlisted grades are matched before officer words, and a bare "Chief"
  is never read as enlisted ("Chief Engineer" is a post). `rankPips` is the
  officer-only alias older callers used. Abbreviations ("(jg)",
  "LCDR", "CPO", "RADM"…) are handled; crewmen and yeomen return null. `pipPlate` lays
  the plate on the ring's tangent at the bottom left, hollow (half-grade) pips at
  the upper-left end.
- Emblems ([token-emblems.js](scripts/token-emblems.js)) sit in a disc at the
  bottom right (`emblemDisc`): the two built-in commbadges (TNG, DS9/VOY) are
  drawn in vector on the starfield disc, and so is the blood-red **Klingon Trefoil**
  (`klingon-trefoil`, outlines traced from a reference image into `TREFOIL`), which brings its own gold-rimmed black disc and skips the plate
  (it is in `VECTOR_EMBLEMS` but branched out first in `drawEmblem`); four more ship as WebP in `assets/emblems/` (Starfleet Command,
  Starfleet Delta, Cardassian Union, Klingon Empire), each carrying a default
  `frame` the maker switches to when it is picked — the Cardassian sits on an
  `oval` plate (`OVAL_ASPECT`), the Klingon shield `plain`; anything else comes from the world setting `tokenEmblems`,
  added in the maker. **Adding a PNG/JPG converts it to WebP** (`convertToWebp`)
  and saves it to `worlds/<world>/sta2e-emblems/`; SVG and WebP are used where
  they are. A library emblem can sit on the gold starfield disc or plain.
- Both are the last layers, so in dynamic mode they ride on the subject over
  Foundry's ring. A promotion or a change of insignia means re-saving the token
  from the maker.

### Visual Novel Stage

A scene marked in Scene Config (**Visual Novel Stage** fieldset, flag `vnMode`)
shows a full-screen backdrop with the characters' standing art over it. The art
is authored in the Appearance Manager's **Stage** tab: each look, and the
Original, carries named poses. Five files: [vn-stage-data.js](scripts/vn-stage-data.js)
(the cast rules, a leaf with **no imports**, covered by
[tests/vn-stage-data.mjs](tests/vn-stage-data.mjs)), [vn-stage.js](scripts/vn-stage.js)
(the overlay and its hooks), [vn-stage-panel.js](scripts/vn-stage-panel.js) (the
GM panel and the flag writers), [styles/vn-stage.css](styles/vn-stage.css), and the
pose data in appearance-data.js. Six things it rests on:

- **Poses are library data, omitted when empty.** A look's `stage: {poses:
  [{id, name, src, scale, offsetX, offsetY, flip}], defaultPoseId}` and the
  library's `baseStage` are left out entirely when they hold nothing, so a library
  with no stage art normalises byte for byte as it did before. `stageFor(library,
  state)` walks the composition stack (condition rule's look, then the gear rule's,
  then the chosen look, then `baseStage`) and takes the first layer that **has**
  poses, so a condition look with no stage art leaves the suit's art up. A mimic
  falls through to the chosen look. `pickPose` matches by trimmed, case-insensitive
  **name**, then the default, then the first pose, so "Angry" stays "Angry" when
  the outfit changes. Covered in tests/appearance-data.mjs.
- **No socket: the cast is derived on every client.** `resolveCast` takes the
  tokens this client may see (characters, or any actor with poses; on the viewed
  level; hidden ones only for a GM, who sees them faded) when `followTokens` is
  on, plus the GM's `vnStage` flag: `overrides` keyed by token id
  (`{x, pose, hidden, flip}`) and `manual` entries for tokenless actors. Nothing
  is written when a token comes or goes. Auto-placed figures are ordered by their
  map x and spread by `autoLayout`. A manual entry for an actor already standing
  through a token is not doubled.
- **The backdrop is the VIEWED LEVEL's** (`canvas.level.background`), so a
  v14 scene with several levels is several locations, and tokens on other levels
  are off stage. A level change redraws the canvas, so `canvasReady` covers it.
  `vnStage.background` (the panel's Image…) and `vnMode.background: "custom"`
  override it; `showMap` drops the backdrop and floats the figures over the map.
- **A DOM overlay sibling to `#board`**, the Q screen flash's host: above every
  canvas layer, below the UI, `pointer-events: none`. Reconciled by entry key,
  never rebuilt: newcomers fade in, leavers fade out, moves slide, and pose or look
  changes crossfade two layers (`_swap`, which awaits `decode()` and lets a newer
  swap supersede one still loading). Every trigger is coalesced into one sync per
  animation frame, since a token drag updates many times a second.
- **One figure geometry in two places:** bottom-anchored at the stage x plus the
  pose's offset, 85% of the stage tall × the pose's scale. `.sta2e-vn-figure`
  (vn-stage.css) and the manager's `.sta2e-ap-vn-figure` preview (appearance.css)
  must agree, or what the GM frames is not what the table sees. An actor with no
  poses shows its current portrait as a framed card.
- **Only the GM writes `vnStage`**, through `patchStageEntry` / `addStageActor` /
  `removeStageEntry` / `clearStage` (which removes the flag with `ForcedDeletion`).
  "Removing" a token figure is a `hidden` override, so the panel's Off stage list
  can bring it back. The panel opens itself once per scene per session for the
  active GM on a marked scene. Macros use `game.sta2eToolkit.openVnStage`,
  `stageCharacter(actorOrToken, {x, pose})`, `setStagePose(key, pose)`,
  `clearStage()` and `getStageCast()`.

### Zone System

Three-file system:
- [scripts/zone-data.js](scripts/zone-data.js) — data model, scene flag CRUD (`FLAG_KEY = "zones"`), geometry (point-in-polygon), BFS zone-distance calculation, range bands (Contact/Close/Medium/Long)
- [scripts/zone-layer.js](scripts/zone-layer.js) — `ZoneOverlay` PIXI rendering layer
- [scripts/zone-editor.js](scripts/zone-editor.js) — `ZoneEditState`/`ZoneToolbar` for hex stamp, polygon draw, flood-fill edit tools

Zones are stored as scene flags. The ruler measurement is patched in `main.js` to annotate distances with zone counts when `zoneRulerOverride` is enabled.

**Multi-zone tokens:** very large ships (Borg cubes, stations) can be flagged via a Token Config checkbox ("Occupies Multiple Zones", token flag `flags.sta2e-toolkit.multiZone`, injected by [scripts/zone-token-config.js](scripts/zone-token-config.js)). Flagged tokens test their full footprint rect against zone polygons (`getZonesForToken`) and may occupy several zones at once. Range is measured to the nearest occupied zone (`getZoneDistanceBetweenTokens`, multi-source BFS); weapon range checks and area-attack target filters use this. Hazards and movement remain center-based. Note: the hazard effect property `establishedEffects.multiZone` in zone-hazard.js is unrelated.

**Dynamic zones:** range bands without a zone grid ([scripts/zone-dynamic.js](scripts/zone-dynamic.js)). Scene Config → STA2e Zones sets the flags `dynamicZones` and `dynamicZoneRadius` (px; blank falls back to the world setting `dynamicZoneRadiusDefault`, 300). Every token carries its own zone of that radius around its **footprint**, measured edge to edge, so a big hull gets a big zone: Contact when touching, Close ≤ R, Medium ≤ 3R, Long ≤ 5R, Extreme beyond (a zone is 2R across). **Drawn zones always win** — dynamic only applies while the scene has none. Anything that asks "what range is this?" or "who shares this zone?" should go through `getRangeContext()` + `measureTokenRange()` / `tokensSharingZone()`, not `getSceneZones()` directly; weapon range, the ship and ground Area pickers, warp core blast, `tokensWithinClose`, the hover label, the ruler and `game.sta2eToolkit.getZoneDistance()` all do.

**Movement** is measured **centre to centre** (not edge to edge — it is the token going somewhere, not two hulls apart) with the same bands, so `n` zones of movement reaches `dynamicReachRadius(n, R)` = R × (2n + 1): a ground Move is 3R, Impulse and Sprint 5R. Point-to-point movement goes through `measureMovement()`, and a result is usable only if `isMovementMeasured()` — a dynamic result deliberately has **null `fromZone`/`toZone`**, so the old `!info.fromZone` guard would silently reject every dynamic move. The drag readout, the Impulse/Warp destination tether, the combat movement warnings and the movement log all use it. With no zone borders on the map, the drag readout and the tether **draw rings** instead (`drawDynamicZoneRings` onto the caller's own Graphics; the tether draws just the `maxZones` reach). Dynamic moves cost no Momentum *from the zones themselves*, since there is no zone terrain to charge for. Terrain and hazards come from **Region Terrain** below, which works on dynamic scenes too. The movement log shows "Starting Position → New Position". Cover stays drawn-zone only. Covered by [tests/zone-dynamic.mjs](tests/zone-dynamic.mjs).

### Region Terrain

Terrain, hazards and obscured areas painted with **Regions**. These are independent of the zone grid, so they work the same on drawn-zone, dynamic-zone and zoneless scenes. There are three RegionBehaviorTypes ([region-terrain-behaviors.js](scripts/region-terrain-behaviors.js)), registered the same way as the Warp Viewscreen: manifest `documentTypes`, namespaced ids, i18n keys, and a **world relaunch** whenever the manifest changes.

| type | does |
|---|---|
| `sta2e-toolkit.difficultTerrain` | Crossing costs `momentumCost` (Threat for NPCs) |
| `sta2e-toolkit.terrainHazard` | One hazard (`terrain` / `lingering` / `immediate`); stack behaviors for several. Its `established` ObjectField is written in code only, and the auto-sheet skips it |
| `sta2e-toolkit.sensorShroud` | `potency` 1–5, plus four switches: `hideTokens`, `affectSensors`, `affectAttacks`, and `hideWithinShroud`. The last one removes the "viewer has a token in the same shroud" exception. It is checked on its own (`hiddenWithinShroud`) rather than inside `sharesShroud`, so sharing a thinner shroud around it cannot lift it |

[region-terrain.js](scripts/region-terrain.js) is the query layer. It imports only region geometry and `HAZARD_TYPES`, and memoises features per scene; the Region and behavior hooks invalidate that cache. Four rules it depends on:

- **Charged once per Region, at its max.** A Region that already contains the move's origin is not charged at all, because leaving costs nothing. Crossings are found by sampling the straight segment through `regionContainsPoint`, which is what keeps holes correct. `regionMovementCost` is added to the zone path cost in `onTokenMove`. The movement card now also posts for a Region crossing that stays inside one zone, or that happens on a scene with no zones.
- **A Region hazard is presented in the same shape as a zone `hazards[]` entry** (`regionHazardView`), plus a `source` ref. [zone-hazard.js](scripts/zone-hazard.js) reaches every hazard through `resolveHazardSource(ref)` (`{kind:"zone",zoneId,hazardId}` | `{kind:"region",sceneId,regionId,behaviorId}`). `setupHazard` / `resetHazard` accept either a ref or the old `zoneId`. Old card payloads that carry only `zoneId` map to a zone ref.
- **Hazards resolve on a GM-only HAZARD ENTRY card, never on the mover's client.** A move posts one card, whispered to the active GM, covering every lingering hazard it entered. Paying for hazardous terrain with Threat posts the same card for those terrain hazards; paying fully in Momentum posts nothing. Rows offer Build & Apply, Apply Established and Ignore, and each marks itself resolved in the message flags. Terrain rows never draw on the Threat pool again: the crossing already *added* that Threat, and RAW spends it on the hazard. The builder can **impose a trait** instead of damage (flat 2 Threat, through `createTraitFromData`). Lingering hazards stay damage-only, since they tick every round.
- **Reveal is the only thing that uncovers a hidden vessel** ([sensor-contacts.js](scripts/sensor-contacts.js)):
  - The officer picks no target. The roll goes to the active GM (socket `sensorReveal`), who takes the candidates as hidden vessels within Long range. A vessel inside a shroud with `affectSensors` counts only if the roll made `3 + potency` successes. The GM picks one candidate at random, sets `flags.sta2e-toolkit.sensorRevealed`, and posts a card: "Bearing 047 mark 15 · Medium range", plus the zone name on a drawn-zone scene.
    - The **bearing** is measured from the scanning ship's nose, Trek-style: 000 dead ahead, 090 starboard, 180 astern, 270 port (`relativeBearing`). It relies on the convention that **ship token art is drawn nose-south**, so at rotation 0 the bow faces map bearing 180 (`SHIP_ART_NOSE_BEARING`) and Foundry's rotation turns it clockwise from there. Art drawn facing another way will read off by that offset.
    - The **mark** (`contactMark`) is an edge-to-edge distance scaled so each band spans ten units: Close 1–10, Medium 11–20, Long 21–30, then Extreme 31–40 for one zone past Long, 41–50 for two, and so on. 0 is Contact.
    - Under dynamic zones, and on zoneless scenes using the default radius, the mark is exact. With drawn zones it is estimated within the band from a typical zone's width, clamped so it never disagrees with the band.
    - Covered by [tests/sensor-contacts.mjs](tests/sensor-contacts.mjs).
  - A roll that fails, finds nothing, or is beaten by a shroud posts the same "No contacts" card, so the player learns nothing from it.
  - The reveal is cleared when the vessel moves, cloaks or decloaks.
  - A revealed **cloaked** ship stays `hidden`. Every client draws a SENSOR CONTACT marker for it straight off the flag (no socket), and `resolveStarshipActionTarget` offers it as an anonymous target.
  - Sensor Sweep is information only: it adds shroud potency to Difficulty and whispers the GM a report.

Attack Difficulty is `concealmentAttackDifficulty`: **+2** on a revealed hidden vessel, otherwise **+potency** inside an `affectAttacks` shroud, and the two never stack. It is applied through `_concealmentDifficultyMod` in the roller, next to Small Craft. That function reads `weaponContext.primaryTargetTokenId` **before** `game.user.targets`, because a revealed cloaked ship can't be Foundry-targeted and arrives only as the explicit pick. Next it prefers the Foundry target over the actor-id lookup, because a reveal is per token and several unlinked ships can share one actor. **Opposed attacks lock their Difficulty before the roller opens, so every lock site must add it too:** the two `_shipAttackDifficulty(…, opposed.difficulty, …)` calls take a `concealmentPenalty` option, and each `pendingOpposedTask` write carries `concealmentPenalty` for the hand-rolled sum in `main.js`. Missing those was why the +2 never landed against a ship using Evasive Action or another defense. It is also applied as the opposed pipeline's `concealmentPenalty`, so it is counted once on each path. Hiding is a `Token#isVisible` libWrapper wrap in [zone-visibility.js](scripts/zone-visibility.js), not `testVisibility`: core never reaches `testVisibility` for a GM or on a scene without token vision. Covered by [tests/region-terrain.mjs](tests/region-terrain.mjs).

### Random Teleport

`sta2e-toolkit.randomTeleport` ([random-teleport-behavior.js](scripts/random-teleport-behavior.js)) is core's Teleport Token with a smarter pick. Core v14 already sends a token to a uniformly random entry of its `destinations`; this type adds **Avoid Occupied** (skip destination Regions whose `tokens` holds anyone — all full falls back to every one), **No Repeat** and **weights** (the destination Region's own flag `teleportWeight`, 1–10, injected into Region Config by `region-pad-config.js`). The pick is [random-teleport-pick.js](scripts/random-teleport-pick.js), a leaf covered by [tests/random-teleport.mjs](tests/random-teleport.mjs). Three things it rests on:

- **It is a separate type, not a patch,** because core's selection is in a private static handler. The move itself is core's `RegionDocument#teleportToken`, and who teleports and who is pulled are ports of core's `#shouldTeleport` / `#getUsersToPull` (with `isActiveGM()` standing in for core's designated-user fallback).
- **The last pick is stored on the token, written in the teleport's own `updateData`** (`randomTeleportLast.<behaviorId>`), so No Repeat is per token, needs no socket, and survives a cross-scene recreation. The mover often teleports without a GM's help and cannot write the behavior.
- **No Choice / confirm dialog.** A player's choice contradicts a random pick, and core's confirm query rejects any type but `teleportToken`.
- **Once Per Token** marks the token (`randomTeleportUsed.<behaviorId>`) in the same `updateData`, for the same reasons, and is checked **before** `stopMovement` so a used token walks on through. The bookkeeping is shared with Door & Light Control in [region-token-uses.js](scripts/region-token-uses.js) (no imports): `hasUsed` / `useMark` / `resetUses` / `injectUsedBy`, each taking the behavior's own flag key. The Used By list walks **every scene**, since a cross-scene teleport recreates the token there with the mark; Reset and `game.sta2eToolkit.resetRandomTeleport(behavior, token?)` remove the key with v14's `ForcedDeletion` operator (`-=` is deprecated). The list refills in place after a reset rather than re-rendering, which would drop unsaved edits.
- **Cooldown** (`system.cooldown`, seconds; shared with Door & Light Control in `region-token-uses.js`, covered by [tests/region-cooldown.mjs](tests/region-cooldown.mjs)) is one timer per behavior in the behavior flag `cooldown: {until, waitEmpty}`. Entries are ignored while `until` is ahead; after it, `waitEmpty` blocks while any *other* counting token is inside, which is the same as "the Region has emptied since the trigger" with no exit tracking at all. A module-level `_local` copy is set before the flag write, so two tokens arriving together cannot both pass. The check runs **before** `stopMovement` (a blocked token walks through); the cooldown starts when it triggers, before any Teleport Delay. **With a cooldown the active GM always teleports** (`_shouldTeleport(..., gmOnly)`), since the flag lives on the behavior; with no GM connected the mover keeps a local-only cooldown. Hidden tokens do not hold the Region open (`_countsForCooldown`). The sheet's status line refreshes each second and has a Clear key.
- **A move that STARTS inside the Region is never an entry** (`startedInside`, core's `testInsideRegion` at `movement.origin`), checked first in both behaviors. A token moving about inside a Region could still raise `TOKEN_MOVE_IN` / `TOKEN_ENTER` (a path clipping the edge), and because the cooldown's "Region empty" test skips the entering token by design, a token that had sat inside through a cooldown was teleported by a move once it ended. Door & Light's exit likewise ignores a move that ends back inside.
- **Teleport Delay** waits on the teleporting client after the movement animation, with the departure sound at the *start* of the wait; the destination is picked after it, so occupancy is current. It cancels if the token is deleted or no longer in the Region, and `_pending` allows one wait per token per behavior, so stepping off and back on mid-wait cannot queue a second teleport.
- **Departure / arrival sounds play from the teleporting client only**, through `AudioHelper.play(…, push)`, which plays locally *and* pushes to the others (all users, or `{recipients}` = the token's owners plus GMs). Every client receives the Region event, so playing it from each would multiply the sound by the number of clients.

### Door & Light Control

`sta2e-toolkit.doorLightControl` ([door-light-behavior.js](scripts/door-light-behavior.js)) switches a picked list of doors, lights and ambient sounds between an **ON** and an **OFF** state (`system.on` / `system.off`): doors open / closed / locked (core plays the door's own sound on a `ds` change), lights and sounds shown or `hidden`, and a light's colour, colour intensity (`config.alpha`) and animation. Triggers: `presence` (first qualifying token in → ON, last out → OFF), `toggle` (each entry flips), `manual`. The sheet's Switch On / Switch Off buttons and `game.sta2eToolkit.setDoorLightState(uuid, true|false|"toggle")` work in every mode; the sheet also injects an **Add Selected** key beside each list, which reads the canvas layer's controlled objects into core's `<document-tags>` input. What a switch writes is [door-light-plan.js](scripts/door-light-plan.js), a leaf covered by [tests/door-light-control.mjs](tests/door-light-control.mjs). Three things it rests on:

- **ON saves each light's look before changing it; an OFF look slot left blank restores it.** So red alert lighting is set on the ON side only. The saved looks and the current state live in the behavior flag `doorLight`, and `saved` is an **array** so an update replaces it — a keyed object would merge stale entries back in.
- **Every write runs on the active GM.** Walls and lights are GM-only documents; Region events reach every client and the others return at once. With no GM connected, token triggers do nothing.
- **Switches are queued per behavior** (`_queues`), so two tokens entering together cannot both read OFF and race.
- **Once Per Token gates TRIGGERING, not presence.** A marked token (`doorLightUsed.<behaviorId>`, written by the active GM when it triggers — even into an already-ON state) is ignored on entry, but under Presence it still counts as inside, so the lights never go off around someone standing there. Same Used By list and reset as Random Teleport (`region-token-uses.js`; `game.sta2eToolkit.resetDoorLightUses`).
- **The cooldown gates TRIGGERING too** (same helpers as Random Teleport's cooldown above): an entry during it, or after it while another token that counts under Triggered By is still inside, does nothing. Leaving still switches a Presence behavior off, and the Switch buttons ignore it. It is checked before and again after the visual-arrival wait, and started at the moment of the trigger.
- **A token trigger waits until the token is SEEN to cross** (`_waitUntilSeen`). `TOKEN_ENTER` / `TOKEN_EXIT` fire when the move is written, at the start of the slide; while a token animates, core merges the animated position into its document, so `token.getCenterPoint()` tested against `region.testPoint` each ticker frame shows when it actually crosses (capped by the end of the animation and a 30 s timeout, raced with the tab being hidden). It only applies on the active GM's client when the token is drawn there — a GM viewing another scene switches at once. The presence exit re-checks who is inside *after* the wait.
- **A switch can be sequenced** (`system.sequence`: `startDelay`, `stepDelay`, `perStep`, `order` = forward / reverseOff / random). With a step delay the targets change a group of `perStep` at a time — doors, then lights, then sounds, each in the order added. `groupUpdates` cuts the groups from the **target list, per kind, before skipping**, so one light already on does not shift every pair after it; a group with nothing to change is dropped and costs no pause. `orderUpdates` then reverses or shuffles whole groups. With `grouping: "tagged"` the groups are instead each target's own **Sequence Group** number (flag `sequenceGroup`, injected into the AmbientLight, AmbientSound and Wall config sheets on its native form path): one group per number, **across kinds** (a door can open with the lights beside it), ascending, and every untagged target its own step after them. `sequence.startDelay` applies to switching on only; switching off waits `sequence.endDelay` instead, and that wait happens **before anything is written** (the state still reads ON), so a token returning mid-wait supersedes it (`_sleepUnless` wakes within 100 ms) and its own ON finds the state already on and changes nothing — writing OFF first would make that ON re-save the lit look as the "original". `sequence.offTiming: "instant"` drops the step delay on the way off (the End Delay still applies), so a sequenced switch-on reverts all at once; `onLeave: "keep"` makes the presence trigger never switch off (only the buttons or the API do). Keeping just the doors or just the lights needs no option — that is the OFF state's "No change".

**Light toggle sounds** ([light-toggle-sound.js](scripts/light-toggle-sound.js)) are a separate, behavior-independent feature on the light itself: flags `soundOn` / `soundOff` / `soundVolume` / `soundRadius` from fields injected into the AmbientLight config's Basic tab. They play on any change of `hidden` — a behavior's switch (so a sequence clicks light by light) or a GM toggling it. **No socket**: `updateAmbientLight` fires on every client and each plays for itself, only while viewing that scene; a radius makes it positional (`canvas.sounds.playAtPosition`, walls on). The state flag is written **before** the first step, so a trigger arriving mid-sequence reads where the behavior is heading; each switch takes a generation number (`_generations`) and a newer one stops an older sequence at its next pause, then plans from the documents as they stand.

### Forcefield Doors

A door wall can be drawn as a forcefield: the **Forcefield** fieldset on Wall Config (`forcefield` plus `ff*` flags on their native form paths, [forcefield-config.js](scripts/forcefield-config.js)) picks a style (Starfleet, Brig, Klingon, Romulan, Cardassian, Borg), colour, intensity, thickness, under / over tokens and three sounds. The field is **up while the door is Closed or Locked and down while it is Open**, so the door control, Door & Light Control, Region Logic and macros all drive it with no new state. Rules in [forcefield-data.js](scripts/forcefield-data.js) (a leaf with **no imports**, covered by [tests/forcefield.mjs](tests/forcefield.mjs)), GLSL in [forcefield-shader.js](scripts/forcefield-shader.js) (the water/beam shader pattern; patterns: hex cells, brig bands, plasma), drawing in [forcefield-vfx.js](scripts/forcefield-vfx.js). The look is checked in [tests/forcefield-browser.html](tests/forcefield-browser.html), served from the module root (click toggles, shift-click flares). Four things it rests on:

- **It lives in `canvas.primary`, not `canvas.tokens`.** The token layer is in the interface group, **above the fog**, so a permanent effect there would show every locked door in an unexplored room. Primary sorts by `elevation` then `sortLayer`, which is also how under / over tokens is done (TOKENS − 50 / TOKENS + 1). Being in primary, it is lit like the map: in a dark scene it darkens too — pair it with a light.
- **No socket.** `updateWall` fires on every client; each ramps, plays the raise/lower sound and flares for itself. A ramp starts **only** from a `ds` change; a scene draw, flag edit or moved wall rebuilds at the current power, so opening a scene never replays every field coming up. Closed ↔ Locked keeps it up and plays nothing.
- **The contact flare is local too**: each client's `updateToken` tests the move (from the placeable's centre — core has not animated it yet — to the source position, extended ¾ of a square because a blocked token stops short) against every raised field (`moveHitsWall`). `game.sta2eToolkit.flareForcefield(wallId, {x, y}, strength)` flares one by hand, locally.
- **The veil is load-bearing.** The output is mostly light (colour far above alpha), but the body carries ~0.55 alpha so the floor under it is dimmed first; at 0.22 a pale map washed the field out to white. The container and mesh are `eventMode: "none"`, or a field over tokens would take the pointer.

Probe failure draws a glowing `Graphics` line with the same ramp. Not yet: non-door walls, a weapon shot flaring the field, a looping hum.

### Region Logic

`sta2e-toolkit.regionLogic` ([region-logic-behavior.js](scripts/region-logic-behavior.js)): one behavior whose triggers, conditions and actions are a **graph of nodes**, not a fixed form. It sits **beside** Door & Light Control and Random Teleport, which stay in the Add Behavior list on purpose. Their sheets carry a **Convert to Region Logic** key that builds the same flow on the same Region and disables the original; a switch that was on stays on. Six files:

| file | is |
|---|---|
| [region-logic-graph.js](scripts/region-logic-graph.js) | the graph and the runner — a leaf with **no imports** |
| [region-logic-nodes.js](scripts/region-logic-nodes.js) | the node catalog, one descriptor per type |
| [region-logic-nodes-toolkit.js](scripts/region-logic-nodes-toolkit.js) | the nodes that reach into the toolkit and core documents — Token Has, conditions, alert, hazard, Transport, Viewscreen, Tiles, Run Macro, Pan Camera, Show Journal — and the pan socket |
| [region-logic-convert.js](scripts/region-logic-convert.js) | Door & Light / Random Teleport system data → graph — a leaf |
| region-logic-behavior.js | the type, the event handlers, the sheet panel, the API |
| [region-logic-editor.js](scripts/region-logic-editor.js) | the visual flow editor window |
| [region-logic-editor-model.js](scripts/region-logic-editor-model.js) | the editor's geometry, edits and templates — imports only the two leaves above |

Covered by [tests/region-logic.mjs](tests/region-logic.mjs) and [tests/region-logic-editor.mjs](tests/region-logic-editor.mjs). Five things it rests on:

- **A node is a descriptor, not a code path** (`{type, label, icon, category, inputs, outputs, defaults, fields?, trigger?, accepts?, summary?, run}`), the Token HUD section pattern again. Adding a feature is one `registerRegionLogicNode` call (also on `game.sta2eToolkit`); the runner, behavior and sheet do not change. `run` returns an output port, an array of them, or null to stop.
- **Wires go port to port, and a node may have several inputs.** A switch node takes `on` / `off` / `toggle`, because a switch's state must be **one** thing however many triggers reach it. Two nodes for on and off would each keep their own state, and the End Delay supersede (a returning token cancelling the switch-off) only works within one queue key.
- **Doors, Lights and Ambient Sounds are separate switch nodes** (`doors`, `lights`, `ambientSounds`, from `_registerKindSwitch`). Each has its own state, queue and saved looks, and shows only its own fields. Its run empties the other two target lists before calling `runSwitch`, so a config can never reach past its kind. By default it **does not wait** for its sequence: it returns `out` at once and the switch runs on (errors logged), because wires leaving one port run in order and a Doors node with a Start Delay would otherwise hold up the Lights wired beside it. `waitDone` makes it wait.
- **The combined `switch` node stays registered but `hidden`** from the palette. Convert builds it, older flows hold it, and it is the only way one sequence can step across kinds (Sequence Group numbers shared by a door and a light). It always waits, as the classic behavior does. Anything asking "is this a switch?" reads the descriptor's `switchState`, never `type === "switch"`.
- **The classic engines are the nodes' engines.** `runSwitch(host, …)` in door-light-behavior.js and `runRandomTeleport({…})` in random-teleport-behavior.js were split out of the old handlers; a `SwitchHost` says where the state is stored. Door & Light keeps its `doorLight` flag; a node keeps `regionLogic.switches.<nodeId>`. A fix to switching or teleporting lands in both behaviors.
- **Per-node state is keyed by node id.** Once Per Token marks `regionLogicUsed.<behaviorId>_<nodeId>` on the token. A Cooldown node uses `region-token-uses.js` with a **slot** (`cooldowns.<nodeId>`; no slot is the classics' single `cooldown`).
- **Every run is on the active GM**, including the teleport, which the classic type sometimes leaves to the mover. Starts run concurrently; wires leaving one port run in order. A run has a step budget (`MAX_STEPS`), so a loop stops instead of hanging the GM.
- **A node may branch with its own context.** `run` may return `{port, ctx}` entries; the runner follows each with that context, in order. **Each Token Inside** (`eachToken`) returns one per token inside (who-filtered, taken when it runs) with `token` set and `movement` null, so what follows acts on each token in turn — one after another, which is what lets Random Teleport's Avoid Occupied see the previous token land. Without a branch context, a teleport's `ctx.token = landed` would leak into the next token's branch.
- **Door Changes (`doorChange`) is the one trigger that is not a Region event.** An `updateWall` hook in region-logic-behavior.js runs it on the active GM for every enabled Region Logic behavior, on any scene, that holds a door node; no doors picked means any door on the Region's own scene. `updateWall` gives only the new `ds`, and the client that changed it is often a player's, so the old state cannot ride in the update options: **every client remembers each door's last `ds`** ([region-logic-doors.js](scripts/region-logic-doors.js), a leaf), seeded from every scene on `ready`, so a GM who becomes the active GM later already has it. "Unlocked" needs the remembered state to have been Locked; a door never seen raises only what its new state shows.
- **The Switch node (`latch`) is memory, not a target.** Inputs `on` / `off` / `toggle` set it and leave by `set`; `check` leaves by `yes` or `no`. It starts off. Its state sits where the door and light switches keep theirs (`regionLogic.switches.<nodeId>.active`, written by `setLogicSwitch`), so the ON/OFF badge and `isLogicSwitchOn` need no special case, and its inspector has Turn On / Turn Off keys. It is how a flow arms itself and disarms after firing once: the **Lock in, unlock to teleport** template arms it on entry and checks it on unlock, and turns it off after the teleport. That template also sends the Doors node `off` with the door set to No change after a teleport, and on **nobody**. A token trigger skips a switch already in the state it asks for (`onlyIfChanged`), so a Doors node left "on" after the GM unlocked by hand would never lock the door again.
- **Concurrent starts race on flag writes.** A group entering together starts one run per token, and a flag write takes a round trip, so every run used to read the old state. `setLogicSwitch` and `setNodesDisabled` therefore hold the value in a pending map (`_heldUpdate`) from the call until the update lands, and `isLogicSwitchOn` / `isNodeDisabled` read it first. A node that checks state and then claims it must do both **with no `await` between**.
- **First Token Only (`firstOnly`)** is the gate for that case: `first` for one token, `blocked` for the rest. Its state is a switch (`active` = used, plus `at`; `stateWords` shows USED / ARMED). It re-arms when the Region empties (`rearmFirstOnlyOnExit`, called from the behavior's Token Leaves handler before the flow runs), after N seconds, or only by its `reset` input, the editor's Re-arm key or the sheet's Reset.
- **Check State (`stateIs`)** asks whether picked doors (locked / closed / closed-or-locked / open), lights or ambient sounds (on / off) or tiles (visible / hidden) are in a state, combined all-or-any, and leaves by yes or no; nothing picked is no. It reads the documents as they stand, so a hand-unlocked door counts. The **Roll to unlock a locked door** template wires Token Enters → Check State → First Token Only → Task Roll → Doors.
- **Triggers that are not Region events** are run by region-logic-behavior.js on the active GM, through `_watchers(type)` (every enabled behavior holding that node type) — Door Changes off `updateWall`; **Combat Round / Turn** off `updateCombat` (a round has no token, a turn carries the combatant's token and only fires if it is inside; under the toolkit's round-robin initiative a round change carries no turn token either, because initiative-order.js parks on turns[0] and then clears it to `null` — that combatant has not started a turn); **Alert Changes** off `updateSetting` *and* `createSetting` for `alertCondition`, firing only when the value really changed (`_lastAlert`); and **Timer**, one 1 s interval (`_tickTimers`) whose interval restarts when a "while occupied" Region empties. The timer runs one node at a time by `ctx.nodeId`, as a Button does.
- **Counter** keeps `regionLogic.counters.<nodeId>`, held like the switches so a group counts one each. `describeState(behavior, node, config)` on a descriptor puts a status line in the inspector (the count); the `image` field type is the audio picker for images and video.
- **Toolkit nodes import their heavy modules on first run** (zone-hazard.js, transporter.js, the viewscreen behavior), so loading the catalog pulls none of them in. **Transport** keeps the token: `playTransporterFx` (transporter.js) plays one phase of whichever VFX engine is set — the shader packet (`playTransporterShaderFx`, no delete) or Sequencer broadcast themselves, the native engine goes out as `transporterNativeFx` — and leaves the token at alpha 0 after "out", 1 after "in"; the move between is `runRandomTeleport`. **Pan Camera** is the one node with its own socket message (`regionLogicPan`, a listener registered in `registerRegionLogicBehavior`). **Show Journal** grants Observer to the viewers before showing it.
- **Any node can be disabled.** A disabled trigger never fires, and a branch that reaches a disabled node stops there. `runGraph` and `triggerNodes` take an `isDisabled(node)` option and ask it **as each node is reached**, so a node disabled earlier in the same run stops the branches after it. The state is the behavior flag `regionLogic.disabled.<nodeId>`: `true` until enabled, or the ms time it re-enables itself (`isDisabledValue`). A timed disable needs no timer; it stops counting once the clock passes it, and the open editor polls once a second to redraw when that happens.
  - It is set by the **Enable / Disable** node (`toggleNodes`: inputs disable / enable / toggle, a `nodes` field of node ids, and Re-enable After seconds). It can also be set by every node's own Enable/Disable key in the inspector, by `game.sta2eToolkit.setRegionLogicNodeEnabled`, or by Reset on the sheet, which now re-enables every node.
  - Disabling again **restarts** a timed disable.
  - `insertFragment` renames ids inside any `config.nodes` array along with the nodes, so a template or a duplicated group points at its own copies.
  - The `nodes` field type renders a checklist of the graph's other nodes. Selecting an Enable / Disable node outlines its targets in red.
- **Each Token Inside has a third port, `done` ("after all")**, returned after every per-token entry, so it fires once every token's branch has finished. Disable things there, not inside the loop: disabling the teleport inside it would stop at the first token. The **Lock in, teleport, then rest** template does exactly this. It also disables the Door Changes trigger, because an unlock during the rest would otherwise reach the Enable / Disable node again and restart the timer.
- **Task Roll (`taskRoll`) posts a Task Maker request card and STOPS the run**, returning null. A player can take minutes to roll, so nothing waits in memory, and a reload does not lose the flow. The card's `taskData.regionLogic` (`{behaviorUuid, nodeId, tokenUuid}`) travels into the roller as `regionLogicContext` (task-maker.js → `openNpcRoller` → state → the Working Results card's `rollData`, which every rebuild spreads forward).
  - The active GM's `updateChatMessage` hook (`_onTaskConfirmed`) keys on `rollData.confirmed`, like the complications card, and calls `resumeRegionLogicTask`. That runs on from the node's `pass` or `fail` port (`confirmedPassed`), with the token re-fetched by UUID and `ctx.event` "taskRoll".
  - The resume uses `runGraph`'s **`{node, port}` start**: that node is not run, only followed.
  - A message flag (`regionLogicResumed`) makes sure one card resumes its flow once.
  - Anyone may roll it, not just the client that posted it. That is why this does not use `taskCallback`, which lives only on the client that opened the roller.
  - With no token in hand (a button, a door), the node posts nothing.
- **Only token enter and leave skip a switch already in the asked-for state** (`_skipIfSame`). A button, a door change or a passed Task Roll is deliberate, so it re-applies the switch. Otherwise a Doors node that still read "on" after the GM relocked by hand would never unlock on a second pass.
- **A teleport no mover started** (button, door, Each Token Inside — `ctx.movement` is null) runs as the token's player owner, so core's pull rules take that player along, and passes `viewSelf: false` to `runRandomTeleport`, so the GM's view does not jump to the destination scene.

Two differences from the classics, both deliberate:

- Once Per Token marks the token as it passes, and the converter puts the cooldown after it. A fresh token entering during a cooldown is therefore used up, where the classics would not mark it.
- Nothing stops the mover's movement before a GM-side teleport; the GM's teleport replaces it.

The graph is one `ObjectField`, which core's auto-sheet does not render, so the sheet's form never touches it. A panel injected on `renderRegionBehaviorConfig` lists the flow (`flowOrder`, each node's `summary`, or its own `title`), an **Open Flow Editor** key, the Button triggers, and a Reset Uses & Cooldowns key.

**The flow editor** (`openRegionLogicEditor`, also on `game.sta2eToolkit`) has a palette of node types, a canvas you can pan and zoom, and an inspector built from each descriptor's `fields`. A field is `{key, label, type, hint?, showIf?(config)}`, and `key` is a dotted config path. The types are:

- text, boolean, audio and color.
- number, where `nullable` makes a blank store null.
- select, whose choices are an object or a function. A `""` key is the blank option.
- `uuids`, with `docType`, `layer`, `noun` and an optional `filter`. Add Selected reads that canvas layer's controlled objects.
- `heading`, which has no key.

A node type with no `fields` shows "Nothing to set". Six things the editor rests on:

- **Geometry is computed, never measured.** `NODE_W`, `HEAD_H`, `ROW_H`, `PAD` and `FOOT_H` in the model place every port. The editor writes the same numbers onto its root as custom properties for [styles/region-logic-editor.css](styles/region-logic-editor.css). Every node part has a fixed height and its borders are box-shadows, so a wire always lands on its dot. Change a size in the model, never in the stylesheet.
- **Every edit is pure.** The model returns a new graph, so undo is a list of graphs. A node drag is the one in-place change, and it moves a **copy**; the graph it started from goes on the undo stack. When the drag mutated the live graph, Undo could not go back.
- **The shell renders once; the parts are redrawn by hand** (`_drawNodes`, `_drawWires`, `_drawInspector`). ApplicationV2's `render()` replaces the whole window, which would drop focus and pointer capture mid-drag.
- **The inspector rebuilds a tick after a change** (`_queueInspector`). `change` fires *before* focus moves, so rebuilding at once removed the control Tab was heading to. A tick later the panel notes where focus landed and puts it back.
- **The canvas has `data-keyboard-focus="true"`, and its keydown stops propagation.** Foundry's keyboard manager listens on `window`. Without both, Delete in the editor would also delete the walls or lights selected on the map.
- **The wire layer is an SVG offset by `SVG_OFF`** (10 000 px) round the origin, with its group shifted back. That keeps wires at negative coordinates drawn *and* clickable.

The rest of its behaviour:

- **Saving.** Edits stay local until Save, which is one `system.graph` update. Closing with unsaved changes asks first.
- **Outside changes.** Another GM's save reloads an editor that has nothing unsaved, and only warns one that has edits. A switch's state change redraws its ON/OFF badge.
- **Adding nodes.** Templates (`TEMPLATES`) go in below the existing flow; two of them are built by the converter. A node added from the palette goes to the nearest free spot (`freeSpot`).
- **Titles.** A node may carry its own `title`, which `normalizeGraph` keeps.
- **Unknown types.** A node whose type is not registered (an extension that is off) keeps the ports its wires use, so nothing is lost.
- **Press.** The panel's macro line and the Press key on a Button node use the saved graph, so Press is disabled while there are unsaved changes.

### Water Surface

`sta2e-toolkit.waterSurface` ([water-surface-behavior.js](scripts/water-surface-behavior.js)) draws animated water inside a Region: oceans, lakes, rivers, swamp, and the emissive liquids lava, acid and sludge. The water is **painted with Regions** — polygon, ellipse, or the Curve tool — and islands are holes. The Region's outline is the shoreline. Registered the same way as the Warp Viewscreen: manifest `documentTypes`, a namespaced id, i18n keys, and a **world relaunch**. Five files:

| file | is |
|---|---|
| [water-presets.js](scripts/water-presets.js) | the style registry and field ranges — a leaf with **no imports** |
| [water-shore-field.js](scripts/water-shore-field.js) | the shore bake — a leaf with **no imports** |
| [water-shader.js](scripts/water-shader.js) | the `AbstractBaseShader` + `QuadMesh`, built lazily, with a probe |
| [water-vfx.js](scripts/water-vfx.js) | per-behavior instances: attach, rebuild, refresh, sweep, ripples |
| [water-wake-vfx.js](scripts/water-wake-vfx.js) | token wakes |

Covered by [tests/water-shore-field.mjs](tests/water-shore-field.mjs) and [tests/water-presets.mjs](tests/water-presets.mjs). The look is checked in [tests/water-shader-browser.html](tests/water-shader-browser.html), served from the module root: the real GLSL and the real bake in raw WebGL 1, one canvas per preset, click to drop a ripple. Its noise is a tiling stand-in for `buildNoiseTexture`. The wave noise is sampled at two features per Wave Size; at one per Wave Size the tile repeat showed as hatching. Six things it rests on:

- **The shore is baked once per shape, on the CPU.** `bakeShoreField` rasterises the Region's polygons **even-odd** (Foundry returns holes as polygons) onto a grid of a few px per cell. R is the **signed** distance to the shore, + in the water and − on the land, **square-root encoded** round 0.5 so the foam band keeps precision in eight bits. GB is the flow direction. A is coverage. `_bakeKey` names everything the bake encodes (reach, foam width, open edges, bank flow, quality); every other field is a uniform and costs nothing to change.
- **No PIXI mask; the distance clips.** `_gFillPolys` fills polygon by polygon and cannot cut holes, so a Graphics mask would drown every island.
  - Coverage is `smoothstep` of the interpolated signed distance over ±0.6 cell. The A channel steps once per cell, and gating on it drew a jagged one-pixel rim round the shore in Foundry, so it is no longer used.
  - Water carried past an open map edge is cut by `uClip`, the scene rect, which is a straight line.
  - **Near the shore the distance is exact** (`_refineNearShore`): within 3 cells of the edge it is measured to the polygon segments, not cell centre to cell centre. The grid transform's contours follow the raster's staircase, which put a zigzag on every diagonal coast. A refined value is kept only if it agrees with the grid value to within 1.5 cells, so the Region's outline past an open edge never becomes a shore.
  - The foam's alpha uses its own coverage (`foamCov`: whole on the water, the swash falloff on the land). Multiplied by `cov`, it dipped to 0.5 on the waterline and showed the map through as a dark contour.
  - Land measures its distance to the **Region's** water only, never to off-map water, or swash would run along the map border.
- **Its own distance transform, with no frame.** hull-sections.js's `distanceField` frames the image in "outside", which here would put surf along every edge of the bake.
- **Open Map Edges.** Cells off the scene rect count as water for the distance (never for coverage), so a sea running off the map has no surf at the border.
- **Follow the Banks** flows along the perpendicular of the blurred distance gradient, signed to agree with the GM's bearing and blended back to the bearing on the centreline. A river that doubles back by more than a right angle can run backwards in the bend; the field's hint says so. The waves are carried with the classic two-phase flow-map blend, so a curving current never smears the texture.
- **World space, premultiplied, shared noise.** The shader works in world px (`uOrigin + vUv * uSize`), so waves stay put when the camera pans. The shore texture is the instance's own; the noise texture is shared and never destroyed. **That noise must really tile**: `buildNoiseTexture` used to wrap its lattice at 64 cells while spanning only 4, and in Foundry every repeat drew a straight seam across the water and blocks in its surf. Its `_fbm` call now wraps each octave at the cells it spans; [tests/noise-tiling.mjs](tests/noise-tiling.mjs) holds the edge jump to a neighbour step. The beam shader shares that texture, so the fix applies to it too. A client the probe turns away gets a still sprite drawn from the same bake, so holes stay right there too.

**The surf is one wave train, and everything on the shore is timed to it.**
- **Waves roll in.** Phase is `d / λ + t`, so crests travel shoreward. A slow along-shore noise offsets the phase, so crests land on different stretches of coast at different moments rather than as concentric rings.
- **How a crest looks.** Each crest has a steep shoreward face and a long trail of foam behind it. It only builds in the shallows (`shoal`). Its froth is two octaves of thresholded noise (`lace`).
- **The run-up follows the same phase taken at the waterline (`g0`)**: it surges fast as a crest lands and drains slowly. A thin sheet of water, a foam front and faint wet sand reach as far as the run-up does.
- **Two traps:**
  - The wet sand is kept at 0.1. Stronger, it showed through the gaps in the lace as dark specks that read as dirt.
  - A liquid with a current (`uFlow.w > 0`, speed > 0) gets `surge` 0.18, a calm edge with light lapping, because breakers rolling in against a river bank read as wrong.

**Swell** (`swellSize`, `swellEvery`; Ocean ships with it on) adds sets of three big surfable waves.
- **Arrival.** Time is cut into slots on two staggered clocks. A hash of each slot decides whether a set comes, with chance = slot length / mean interval, and a coarse noise patch decides which stretch of coast it hits.
- **Life of a wave.**
  - **It is a ridge sized in GRID SQUARES, never foam widths.** Its half-width `w` is `uGrid * (0.7 + 1.3 * size)`, about 1.4 squares at 55%. It rises up to 7 squares out, but never past 85% of the Region's deepest point (`uSwell.z`, measured from the bake in `_build`), and travels at about 0.6 squares a second.
    - The first versions sized it off the foam width and started it about 3 foam widths out. On a 180 px grid that drew thin, faint contour lines nobody read as waves.
    - That failure only showed in Foundry, never in the small preview. **Check swells live** (log in, find the mesh under `canvas.tokens` by `uSwell` in its uniforms, and watch it).
  - **Shading, not foam:**
    - a translucent turquoise face toward the shore, which narrows as the wave steepens and catches the glitter;
    - one crisp crest line;
    - a long shaded back.
  - **It must not trace the shoreline.** A crest at a fixed distance is just an offset of the coast, and read as a contour line. A slow per-wave noise along the crest (`along`) does four things:
    - shifts the crest position by up to ±0.65 squares, settling onto the shore line as the wave lands;
    - varies its height;
    - moves the break point, so higher sections break first and the wave **peels** along the beach;
    - gates where white water spills down the face as the wave steepens.
  - The face blends only half-way toward a slightly lifted shallow colour, over a dark trough. At 0.7 toward a pale colour, it milked out the whole near-shore band. The crest line is broken into glints by the lace.
  - It feathers and spills as it shoals, then breaks in the shallows (`brkAt`, 0.8–1.7 foam widths depending on `along`) into a white wall.
  - **Foam rides it:** a lacy cap along the crest, and old foam scattered over the back (`lace` thresholded). Both thicken as it steepens.
  - **The crash is timed off the wave.** `tb` is the seconds since this section broke: `(k - kb) * T`, with `kb = 1 - brkAt / start`. Every client sees the same crash.
    - **Plunge:** the lip lands ahead of the face just before the break.
    - **Impact:** an explosion of white water that blooms out from the crest and settles over about a second.
    - **Shore slam:** a burst on the waterline when the wave arrives (`ts = (k - 1) * T`). It works against rocks as well as sand.
  - **Waves crash on open water too.** For 60% of waves, `hash11` of the set seed and the wave index picks a distance 40–78% of the way out. A coarse noise (`offSect`) picks the stretches that break there.
    - The crash is the same plunge, impact and spray as the shore break, timed by `tOff`.
    - The wave then loses 40% of its height and carries the white water on its crest for a few seconds, before breaking again at the shore.
    - A called set takes its seed from its start stamp. Every client therefore sees the same offshore crashes.
  - **Spray is its own term (`spray` → `mist`), composed after the foam.** It is white, broken into drifting wisps by noise, and adds alpha on its own, so it can hang over the sand. The shore slam's band is kept narrow (`landReach * 0.6`) so it fades well inside the discard bound. The churned trail behind it is kept short and inside the breaking zone, because a long one whitewashed a whole small pool behind every set.
  - It then surges up the shore.
- **The surge's reach is tied to the shader's discard bound** (`landReach * (1 + 1.4 * size)`). Running past that bound, the surge ended in a hard edge.
- **Sets are hashed from `uTime`, so `uTime` is the WALL CLOCK** (`Date.now()`, wrapped daily for float precision), not a per-client counter. With a counter, every player would see different sets. **Never hash it with `fract(sin(n) * 43758)`.** At wall-clock magnitudes the slot numbers drive `sin` to arguments around 500 000, where GPU float32 `sin` has no precision left. The hash returned near-constants and no set ever came in Foundry, while the preview, on a page-load clock, looked fine. `hash11` is a sin-free hash fed `mod(slot, 4096)`, and the preview now runs on the same wall clock.
- Flowing liquids scale the swell by `surge` too.
- **A called set** (the sheet's **Send a Set Now**, or `game.sta2eToolkit.sendWaterSet(behavior)`, GM only) stamps the behavior flag `swellAt` with `Date.now()`.
  - The renderer passes the stamp in the shader's clock as `uSwell.w`, and drops it after two minutes.
  - The shader runs it as a third set covering the whole coast, at no less than 0.6 size, even with random swell off.
  - It needs no socket, and a client that joins mid-set sees it part-way through.
  - The discard bound takes the called set's size into account.

**Sun glitter, and why it is not one big highlight.** A broad `pow(·, 70)` highlight drew white blobs across the whole surface that read as floating cotton. The broad sheen is now tight and dim (`pow 180`, 0.45).
- **The sparkle is hashed cells, never the noise texture.** The texture is one 256 px tile, so anything thresholded out of it recurs on a fixed lattice, however it is scaled or rotated. Two drifting noise layers were tried; in Foundry they still showed a grid of identical blobs.
  - Now each cell (0.32 of a grid square) takes its point, size and flash timing from `hash31` of its integer coordinates.
  - The point stays clear of the cell edge, so no neighbour lookup is needed.
  - It flashes only where the wave normal faces the sun.
- Anything else sampled from the noise texture must break its repeat:
  - The second wave layer is rotated as well as scaled.
  - The foam lace tile is 3.2 foam widths, because at 0.85 it showed a checker over every breaking set.

**Caustics** (`caustics` 0–100, uniform `uCaustics`; the **Swimming Pool** preset sets 75, every other preset 0) are the net of light the surface focuses onto the floor. The pool preset is clear, low-opacity water (55%, so the map's floor shows through), little surf, and no swell.
- **The net is cellular, not noise.** `causticNet` draws walls where F2 − F1 of moving hashed points is near 0 (a 3 × 3 search). The points come from `hash31` of their integer cell, so nothing repeats, and each one circles its own home. A first version used ridges of the noise texture and drew loose squiggles that never closed into cells.
- **Two nets.** They are at unrelated scales and angles; the brightest light is where their walls cross.
- **The look follows the waves.** A coarse noise warp bends the walls, and the lookup is offset by the wave normal, so the net wobbles with the surface.
- **Depth.** The net is strongest in the shallows and fades to 45% in the deep.
- **Precision.** The clock is `mod(uTime, 6283.2)` before it reaches `cos`/`sin`. That keeps the arguments small; it is the same precision trap as the swell hash.

**Sun Glitter** (`sparkles`, a boolean, on by default; uniform `uSparkle`) multiplies the hashed-cell sparkle to zero, which also takes it off a swell's face. It is not in the presets, so choosing a preset never switches it back on. The broad sheen (`spec`) stays.

**Turbulence** (`turbulence` 0–100, uniform `uRough`; 0 in every preset, and every term is gated on `uRough > 0`, so a calm sea renders exactly as before) is a rough-weather overlay, not a separate style:
- **Chop.** `waveLayer` gains a third, fast cross-chop layer, rotated about 70° and at ×4.7 scale, so its tile repeat shares no ratio with the other two. The wave clock speeds up by up to 1.8×. The normal's amplitude is floored at `0.7 × uRough` (a rough sea is rough whatever Wave Height says) and steepened.
- **Storm light.** The colour is pulled toward a darker, desaturated slate, and the troughs (low `h0`) darken further. Glitter and sheen fade, because the sun has gone. Glow liquids are left alone.
- **Whitecaps** sit on open water only, past the surf band (`open`, from 1.1 to 2.6 foam widths out). They are the peaks of `h0`, gated by a drifting patch noise so caps flare and fade instead of sitting on every crest, and broken up by a finer noise.
- **Spindrift** is foam streaked down the wind, which is the **Flow Direction** bearing even when Flow is Still. It is two samples stretched about 12:1 along the wind, at unrelated scales so neither one's across-wind repeat shows as even stripes, under a coarse patch noise.
- **Surf.** The surf runs faster and up to 1.5× heavier, and spray tears off the waterline and the caps.
- **Foam strength.** The whitecap and spindrift foam is added *outside* the `uShoreCfg.y` multiply, so Foam Strength 0 still leaves a stormy sea white-capped.

**Judge the look at map scale.** The preview's `GRID` is 30 px, so a canvas is about 16 × 10 squares, close to a real beach scene. At 50 px nearly the whole canvas sat inside the surf band, and the water looked far busier than it does in Foundry.

**Wakes** follow the ring dust wake's pattern: each client's own `updateToken` hook follows the token's animated `mesh.position` and pushes a ripple into the instance under it (`addWaterRipple`). The shader draws them from `uRipples[8]`, so a wake costs uniform writes, not sprites. No socket, not gated by `sta2eScriptedMove`, and nothing for a token this client cannot see. The client setting `waterQuality` (high / low / off) is per machine; it re-syncs through `resyncWater`.

### Storm Vortex

`sta2e-toolkit.stormVortex` ([storm-vortex-behavior.js](scripts/storm-vortex-behavior.js)) draws a rotating storm inside a Region, seen from above: spiral arms, an eye and eyewall, emissive plasma veins and lightning. Presets (Hurricane, Typhoon, Plasma Storm, Ion Storm, Dust Storm, Firestorm, Subspace Singularity) live in [storm-presets.js](scripts/storm-presets.js), a leaf; picking one writes its defaults into the fields, as the water presets do. It is the **look only** — stack Terrain Hazard / Difficult Terrain / Sensor Shroud on the same Region for rules. Registered like the Water Surface (manifest `documentTypes`, i18n keys, **world relaunch**). Client setting `stormQuality` (high / low / off). Covered by [tests/storm-vortex.mjs](tests/storm-vortex.mjs); the look is checked in [tests/storm-vortex-browser.html](tests/storm-vortex-browser.html), served from the module root (click to strike, `?t=ms` freezes, `?collapse` loops a collapse and `&ct=ms` freezes a moment of it, `?compare` draws each preset lit and flat side by side, `?only=id` one preset). Nine things it rests on:

- **Volume is faked on a height field, not raymarched.** `heightAt` re-evaluates the cloud a step toward the sun (`uSun`, from the Sun Bearing via `sunVector`) for slope lighting, two longer steps for self-shadow, and Cloud Height away for the shadow cast on the map (premultiplied black under the cloud). The height is `cloudHeight`, a wide ramp of the noise — **not** the density, which is a hard threshold sitting at 1 across a whole cloud and lit it flat. The samples reuse the pixel's turbulence warp and run `uOct - 2` octaves; they are skipped when Volume and Ground Shadow are 0, and Low quality drops the self-shadow. Plasma and lightning are added after the lighting and never shaded.

- **Every client draws the same storm with no socket.** The clouds are hashed value noise in the shader ([storm-shader.js](scripts/storm-shader.js)), never the shared noise texture, which is built from `Math.random`. The rigid rotation and the flow-map phases come from `stormClock` ([storm-lightning.js](scripts/storm-lightning.js), a leaf) off the wall clock in double precision, and lightning from `strikesBetween`, a PRNG seeded by the behavior uuid and the 0.25 s time slot. Nothing there may call `Math.random` — which is why the bolt path is a seeded copy of `buildLightningPath`. Strike Lightning Now is the flag `strikeAt` (`game.sta2eToolkit.strikeStormLightning`), seeded from its stamp.
- **Anything that varies with radius runs on a two-phase flow-map blend** (`uCycle`, `CYCLE_S` 7 s): inner spin (shear), inflow, the turbulence warp, the plasma pulse. Each phase resets while its weight is 0 and re-rolls its noise offset then, so differential rotation never winds up and the shader never sees a large clock. Rigid spin is the uniform `uPhase`, already reduced mod 2π.
- **The eye is the bounds' centre, not `regionCentre`**, which can fall back to a random point; the sheet's Set Storm Centre writes `centerX/Y`.
- **The Region's outline is a feathered mask texture** (polygons filled even-odd, blurred by Edge Softness), remapped in the shader with `smoothstep(0.5, 1, a)` so the feather lies inside the Region. Bolts are Graphics drawn once per strike and faded by alpha; a bolt whose strike point falls outside the Region is not drawn. Thunder plays locally on each client (never pushed), at most one every 1.5 s.
- **A singularity is a core and a gravity well, both optional terms on every storm** (Core Glow / Size / Flare / Pulse, Gravity Well, Gravity Waves; all 0 except on the Subspace Singularity preset and a faint Firestorm core). Gravity adds steep inner spin and an extra `1/r` twist in `phasePoint` (so `heightAt` sees it too) and piles cloud up round the core; the core is an emissive disc, a light-source bloom, an accretion ring turning at `3 × uPhase` (a whole multiple, so its wrap stays seamless), lens-flare streaks and inward rings, and near it `sunL` bends the volume light toward the middle so the clouds are lit from the core. The pulse and ring phase come from `coreClock`. Since strong inner spin drifts the flow-map phases apart, `cycleSecondsFor(shear, gravity)` shortens the cycle; it is a pure function of the fields, so the clock stays shared. **Never write `pow(x, 2.0)` in this shader**: GLSL's `pow` is undefined for a negative base, and a squared distance inside a ring gave NaN; use `x * x`.
- **A collapse is a flag stamp, and its whole timeline is analytic** ([storm-collapse.js](scripts/storm-collapse.js), a leaf with no imports). Collapse & Detonate (`collapseStorm`, GM only; also on `game.sta2eToolkit`) stamps the flag `collapseAt`; every client derives from `collapseState(now, stamp, collapseTime, collapsePause)` — three beats: the fall, the **suspense pause** (held collapsed as a dimmed ember whose `throb` quickens like a heartbeat; `cloudFade` takes the clouds, their ground shadow and new lightning away so the ember is alone — the shader zeroes everything drawn before the singularity section, not the core) and the detonation at `detonationS(collapseTime, collapsePause)`, the one number the damage scheduler waits on too — how far the storm is squeezed (`uCollapse.x` divides the storm coordinates, so the core shrinks with it), how hot, its extra spin, the flash, the shockwave's run and where each seeded debris particle is (`particleAt`) — nothing is integrated per frame, so a client arriving mid-collapse lands on the same frame. The blast is a separate container above tokens and **outside the Region's mask**, running to the Region's farthest corner (`shockReach`). Once done the storm is not drawn until `restoreStorm` clears the flag. Sounds play locally and only inside the first 0.5 s, so a late arrival is silent.
- **The shockwave is its own shader** ([storm-shock-shader.js](scripts/storm-shock-shader.js); two ring sprites are the fallback): a ragged front (its radius pushed about by angular noise), a white edge sharp outside and bleeding inside with a plasma fringe beyond and a core-coloured band behind, radial filaments trailing it, a premultiplied-black rarefaction band for contrast, an echo, and light rays from the eye. Its inputs come from `shockFronts(blastS)`, shared with the fallback and the preview. The core dims to an ember (`hush`) at the start of the pause, or in the last `HUSH_S` of the fall when the pause is 0. Each client also **shakes its view** as the front passes the middle of it (`playCanvasShakeLocal` from scene-effects.js, seeded from the stamp, harder near the eye; client setting `stormCameraShake`), and **jolts every ship inside the Region** as the front reaches it, with a hit effect (`_hitFx`: the hull flashing from a copy of the token's own texture — never destroy it — a shield arc on the eye side, or a hull glow when the shields are down or bypassed, and sparks thrown away from the eye; skipped for a token this client cannot see, so a cloaked ship is not given away; the Ship Hit Sound plays with it, local, silent past 0.25 s late, at most 3 in any 150 ms) — the token's mesh pushed outward and rung down, then handed back to core with `refreshPosition`/`refreshRotation`, so the document never moves. Jolts are released on teardown and when the blast ends.
- **The shockwave's damage is timed by the active GM off the same stamp.** An `updateRegionBehavior` hook on `isActiveGM()` schedules `_detonate` for the detonation; it takes the ship tokens (`isShipActor`) inside the Region **at that moment** (ships that fled during the collapse are spared) and hits each when the drawn front reaches it (`shockArrivalS`, the inverse of the ring's ease) through `CombatHUD.applyDamage`, Resistance subtracted unless Shockwave Pierces, with High Yield and **`bypassShields`** passed through. `bypassShields` is an `applyDamage` payload option of its own: the hit is resolved as if the shields were at 0 (one breach, plus High Yield's) and the shields are left as they are. **Shockwave Destroys** (`collapseDestroy`): `normal` leaves a lethal hit to the usual Destruction Imminent card; `lethal` passes `destroyOutright` (also an `applyDamage` option, read by `_resolveAttackOutcome`'s already-critical branch only — a hit that first takes a ship critical still only disables it, as RAW) so it goes straight to `_destroyShip`; `all` skips damage and calls `_destroyShip` on every ship it reaches. Wrecks are left out of the blast — the Terrain Hazard's path. That needs the active GM viewing the scene (applyDamage works on canvas tokens); otherwise it warns and applies nothing. A reload mid-collapse drops the pending damage. The floating **Storm Control** panel ([storm-panel.js](scripts/storm-panel.js), from the sheet's Pop Out Storm Controls or `game.sta2eToolkit.openStormPanel`) owns no state: each control writes the behavior and it re-renders on `updateRegionBehavior`. It imports storm-vortex-behavior.js, so the sheet loads it with a dynamic `import()`.

### Spatial Anomaly

`sta2e-toolkit.spatialAnomaly` ([spatial-anomaly-behavior.js](scripts/spatial-anomaly-behavior.js)) draws a wormhole, a rift or a spatial distortion inside a Region, which can **open and close**. Four forms (`wormhole`, `rift`, `distortion`, `blackHole`) and nine presets (Black Hole, Bajoran Wormhole, Unstable Wormhole, Transwarp Aperture, Subspace Rift, Temporal Rift, Quantum Fissure, Temporal Anomaly, Gravimetric Distortion) in [anomaly-presets.js](scripts/anomaly-presets.js), a leaf; picking one writes its look fields, as the storm presets do. Ships can travel through it (below); stack Terrain Hazard / Sensor Shroud for other rules. Registered like the Storm Vortex (manifest `documentTypes`, i18n keys, **world relaunch**), and it shares that behavior's Region mask (`buildRegionMask`), clocks and centre picker. Client setting `anomalyQuality`. Covered by [tests/spatial-anomaly.mjs](tests/spatial-anomaly.mjs); the look is checked in [tests/spatial-anomaly-browser.html](tests/spatial-anomaly-browser.html), served from the module root (click opens / closes, `?t=ms` freezes, `?strip&only=id` draws the opening and closing as a row of moments). Nine things it rests on:

- **Open or closed is one flag, and the timeline is analytic** ([anomaly-aperture.js](scripts/anomaly-aperture.js)): `aperture: {open, at, from, stay}`, no socket. `from` is how far open it was at the stamp, so a close can interrupt a bloom without a jump. Closing by itself after Stay Open is derived, not written, so **ask `isAnomalyOpen`, never the flag's `open`**. `stay` is a snapshot of the field: read live, editing Stay Open brought back a mouth that had already closed.
- **Opens for Ships acts on ships arriving and leaving, not on their being there** (active GM only, off token hooks, final positions from `towBox`), so a GM who closes it by hand is not overruled by the next nudge beside it. Hidden (cloaked) ships never open it.
- **The transit flare waits until the token is drawn at the mouth.** `TOKEN_ENTER` fires when the move is written; `_watchInbound` follows the token, and one that has left the Region without moving was teleported, which counts as going through. Local on every client, never for a token this client cannot see.
- **The rift's glow fades on an ellipse** (`side`), not on `|y|`: that drew the glow as a rectangular box round the tear. It opens lengthwise first, then parts.
- **A wormhole can be painted two ways**, chosen by `twister` (0–100, 100 only on the Bajoran preset): `wormhole()`, the spiral, or `twister()`, near-circular rings of smeared cloud wound into a corkscrew that draws back from a glowing eye (`eye`, its size), after the show. Always call `paint()`, which picks. How far the eye has opened is `apertureState`'s `eye`: shut until 0.6 of Opening Time, fully open at 1.6 of it (so it runs on into the open phase), wound shut again first on closing; the flag stores it as `eye` beside `from` so an interruption does not jump. The eye pushes the rings outward (`rs`) rather than covering them, the core light and flare are off (`bare`), and the streaks' length is set by how fast the noise changes along `l`: slower and it turns to neon threads. The coil leans WITH the spin, opposite to `wormhole()`'s (and `coat` flips with it), so turning and unwinding both draw it inward; leaning the other way the rings poured out and were pulled back. **The opening jet** (`jet`, `jetPlume`) is a plume marched up the funnel's axis from the twister's swaying `foot()`, bent over so it reads from straight above; its reach is `apertureState`'s `jet` (out at 0.28–0.62 of Opening Time, back in by 1.3), stored in the flag as `jet` for the same reason as `eye`, and it costs nothing once it is in. **Instability** (`instability`, 80 on the Unstable preset, 0 elsewhere) is `unsteady(st, now, seed, k)` in anomaly-aperture.js, laid over `apertureState` each frame: size lurches, the eye clenching, light surges and spurts of the same jet in random directions, all from the wall clock and the behavior's seed, so every client matches; the shader adds a slow domain warp in `paint()` and a whipping `foot()` (`uChaos`). It never changes whether the mouth counts as open. `migrateData` gives a behavior saved before these fields its own preset's values.
- **A black hole's look is ray-traced, not drawn** (`blackHole()`, lengths in Schwarzschild radii): each sight line is marched with light's real bending and coloured where it crosses the disc's plane (`disc()`), so the arcs over and under the shadow and the brighter approaching side fall out at any tilt. The ring of trapped light is drawn from its known radius (2.598), because the marched one came out dotted. The map cannot be bent, so Stars Within draws lensed stars of its own over a dark veil. No flash or core light may show inside the shadow. It is the one preset with a tilt of its own (`PRESET_TILT`, 72): `tiltAfterPreset` lets the sheet follow it only while the tilt is still the last preset's own.
- **The wormhole's radius is compressed (`pow(r, 0.75)`) and its twist kept low.** At 0.55 with a tight twist the noise drew out into hairlines and it read as a galaxy, not a cloud funnel.
- **Tilt is real 3D, and tilt 0 is the flat path byte for byte (±1/255).** `tilt` (0–75°), `tiltToward` (the bearing the mouth leans toward) and `depth` are **not in the presets** — how this one is seen, not what it is — so picking a preset keeps them (but see the black hole's tilt). The eye is orthographic, straight above. A wormhole is a funnel (`funnelZ`) marched along the view ray inside its own cylinder for its first **two** walls, each painted by the flat `wormhole()` at the plane point it hit; wormhole() must never be called inside the march loop. The core and the opening flash sit down the throat (`sunk`) and always face the eye. From the side it is **thick cloud, not a skin**: `coat` is a volume on the funnel's outer side only (never in the throat, or it speckles the painted interior), marched front to back with the two painted walls let in at their own heights, replacing the bare outer wall as the tilt grows (`body`). Its distance off the wall comes from the straight-up and straight-across gaps, not the slope, which is near infinite down the tail and drew the coat as a spike; blue cloud and gold glow are **mixed, never added**, or the tail goes white. `thickness` (Cloud Thickness, also not in a preset; `uWave.w`) at 0 is the bare skin. It costs about 4x the flat wormhole, so Low quality takes longer steps and skips the shading sample. In the bare skin a wall seen through the tail takes the tail's fade too (`seen`), or a scrap of inner wall floats free below the core. A rift walks down shifted copies of its own edge (`riftEdge`) to find its walls; a distortion turns the sphere's point into its leaning axis' frame, and only its rings lie in the tilted plane. The panel's Tilt / Faces sliders preview locally (`previewAnomalyTilt`) and write on release. Check with `?tilts&only=id` in the preview (one preset at a time: a page holds 16 WebGL contexts).
- **Region Logic has a Spatial Anomaly node** (open / close / toggle, and `check` leaving by yes or no; a blank target is the anomaly on the same Region) and a **Travel through a wormhole** template, which teleports a ship only while the mouth is open. A plain Random Teleport on the Region ignores the mouth.

- **Going through** is [anomaly-transit.js](scripts/anomaly-transit.js), with the eye's geometry in [anomaly-eye.js](scripts/anomaly-eye.js) (a leaf); covered by [tests/anomaly-transit.mjs](tests/anomaly-transit.mjs). A token gets in by flying into the eye when **At the Eye** (`transit`: none / teleport / hold, `transitWho`, `destinations`) says so (`moveToken`, active GM only), or by the panel's **Send Selected** / `game.sta2eToolkit.sendThroughAnomaly`. It comes out of the destination Region's own anomaly (opened, and shut again if it was shut), or lands in a plain Region, or is held. Six rules:
  - **A held token is its whole `toObject()`** in the world setting `anomalyHold` (spawn-buffer.js's group shape plus `data`), so damage, conditions and flags come back; never rebuild one from its actor. It is stored before the token is deleted, and a group whose actor is gone is refused, not dropped.
  - Held groups come out from the panel's **Bring Out** or the **Held in Anomalies** list on the Ships and Transporter tabs (`mountHeldPanel`, mounted *after* the tab wires its own buffer, which uses the same button classes). The spawn window's locations gained `anomaly:<region id>`: the Ships tab flies its queue out of it (`bringThrough`), the others place beside the mouth.
  - **Our own moves carry `sta2eAnomalyTransit`**, which is why a far mouth never takes a ship that is coming out of it; a `displace` (any teleport) is never an entry.
  - Open is asked when the token is *drawn* in the eye, not when its move is written. A move made then would queue behind core's slide, so a token still flying only shrinks and fades. An Impulse arc is many scripted updates: a crossing is remembered and acted on at the last, unflagged one.
  - While small and faded a token keeps its real alpha and scale in its flag `anomalyTransit`; the active GM restores any left over a minute old on `ready`.
  - Hidden (cloaked) tokens go through with no opening and no flare. A towed ship is not taken along.

GM controls: Open / Close / Pop Out on the sheet, the floating panel ([anomaly-panel.js](scripts/anomaly-panel.js), also on the toolkit widget as Spatial Anomalies), and `game.sta2eToolkit.setAnomalyOpen(behavior, true|false|"toggle")`, `isAnomalyOpen`, `openAnomalyPanel`.

### Planetary Rings & Orbital Views

[star-system-scene.js](scripts/star-system-scene.js) builds five planet layouts:
Encounter, High Orbit, Low Orbit, Ring Plane and Overview (`PLANET_SCENE_LAYOUTS`).
Every planet goes through `placeBody`, so a ringed procedural body gets the same
three things wherever it is placed. That includes the system map.

- **Rings are split into two tiles for 2.5D.** `planetPixelRows`
  ([planet-generator.js](scripts/planet-generator.js)) takes a `ringLayer` option:
  - `back` is the globe plus the far half of the ring (`ringZ <= 0`).
  - `front` is only the near half, over transparency.
  - The invariant is that **front composited over back equals `all`**, and
    [tests/planet-ring-layers.mjs](tests/planet-ring-layers.mjs) checks it.
  - `sceneImage` is now the back layer and `sceneRingFront` is the front one. The front
    tile sits at `elevation` 10, because `canvas.primary` sorts by elevation before
    anything else: a ship at 0–9 flies under the near arc, a higher one over it.
  - `proceduralSceneImageIsCurrent` fails for ringed art that has no front layer, so
    older art regenerates once.
  - `planetSceneRingFront` returns "" once the portrait is replaced, the same rule
    as `planetSceneImage`.
- **Each ring gets a Region** (`ringRegionData`):
  - Shape: an outer `ellipse` with the inner one as a `hole`. It is squashed by
    `cos(axialTilt)` exactly as the renderer projects the ring, and rotated with the tile.
  - Its radii come from `ringVisibleExtent`, not from the material's 0.61–1.0 layout.
    That function measures where the rendered coverage reaches a useful share of the
    ring's peak. The faint inner rim and outer strand barely show, so the fixed limits
    made the Region visibly larger than the painted ring.
  - Behaviors: Difficult Terrain (1) and a Sensor Shroud (potency 1, tokens not hidden).
    The dialog's ring-terrain box drops the behaviors but keeps the Region, because the
    dust wake needs it.
  - The Region is only made for procedural art, where the geometry is known. Custom
    ring art gets no guessed Region.
- **Low Orbit and Ring Plane render a crop, not a scaled disc.** The `viewport`
  option `{width, height, radius, cx, cy}` renders part of a globe that may be
  20 000 px across, and its centre may be off the image.
  - The crops are saved by `saveProceduralViewCrop`, at half the scene resolution
    (`CROP_SCALE`).
  - `view: "ring"` looks face-on down the pole.
  - The whole-disc path keeps its original expressions, so cached textures stay byte-identical.
  - Both layouts need a procedural recipe.

**GPU planet renderer** (branch `planet-3d`; opt-in through the world setting
`planetRenderer`, default `cpu`): [planet-bake.js](scripts/planet-bake.js) bakes a recipe into
six cube-map layers (surface, relief, emission, clouds, cloud relief, shadow) across a pool of module workers
([planet-bake-worker.js](scripts/planet-bake-worker.js)), and [planet-gl.js](scripts/planet-gl.js)
lights and draws them in one fragment shader. Four things it rests on:

- **The bake samples through the CPU renderer's own sampler** (`createPlanetSurfaceSampler`
  in planet-generator.js, which `planetPixelRows` also calls), so no material was
  rewritten and the two cannot drift. Splitting that sampler out left every CPU render
  byte-identical; keep it that way.
- **Relief is recovered by probing, not by a height map.** The materials shade
  themselves by stepping toward the sun, which is linear in the sun's horizontal
  direction. Each texel is sampled with the sun overhead (colour) and tilted east and
  north at incidence `PROBE_COS` 0.7 (slopes); the shader recombines
  `1 + a·slopeEast + b·slopeNorth`. 0.7 sits above every material's low-sun shadow
  threshold, so the probes carry facing slope only.
- **Low-sun shadows are traced, not probed.** A sixth layer stores the height each
  material marches over itself (`occluder` on the mountain lighting, `heightAt` /
  `shadowGain` on the gas and greenhouse materials, `deckHeight` / `castGain` on the
  weather), and the shader marches it toward the sun with that material's own reaches,
  smoothstep widths and cut-offs (`SHADOW_KINDS` in planet-gl.js). A low sun also throws
  the cloud deck's shadow sideways. Crater-floor shadows on barren worlds are not traced
  yet. Those accessors are for the GPU only; nothing on the CPU path reads them.
- **The three probes share the sun-independent work.** `sampleProbes` (the sampler) and
  `prepare` / `shadeFor` (the ground material) evaluate terrain, colour fields, rivers,
  ocean and ice once and shade per sun; `sample` is `sampleProbes` with one sun, so the
  CPU path is the same code. A sun flagged `overhead: true` (bake only) skips the
  neighbour lookups, whose slopes are zero there. About 1.6x faster than three samples.
- **Bakes are queued, pooled and cancellable.** One worker pool (up to `MAX_WORKERS` 24,
  kept 30 s after the last bake) serves every bake, one bake at a time; strips are 8-16
  rows, so an aborted `signal` settles within one strip. `bakePlanetProgressive` shows a
  256 bake first. On a 32-thread machine a terrestrial world bakes in ~0.5 s (256),
  2.5 s (512), 8 s (1024) and 32 s (2048, what a 4K export needs).
- **The shader repeats `planetPixelRows`' lighting term for term**, and `planetViewParams`
  repeats its view maths — a change to one must go to the other. That is why ring layers
  composite exactly (front over back = all) and crops line up.
- **Rings come from a LUT**, 16-bit depth and running integral split over byte pairs
  (linear filtering stays linear in the encoded value), for the CPU's footprint prefilter.

**How saves choose.** `renderPlanetArt` (planet-generator.js) is the one entry point for saved
art (`uploadProceduralRender`) and the planet viewscreen. Under `gpu` it imports planet-gl.js on
demand (planet-gl imports planet-generator, so a static import would be a cycle) and takes the
GPU only when `planetGpuFaceSize` allows it: never stars or asteroids, never a view needing more
than 1.6x a 2048 face (a whole 4K globe passes, Low Orbit crops do not). No WebGL or any GPU error
falls back to the CPU per view. GPU files are named `…-<body>-gpu-<hash>-<tag>.webp`: the hash
stays last because `proceduralSceneImageIsCurrent` and `planetSceneRingFront` match on it, and
the `-gpu` keeps the two renderers' files apart. Existing art is not regenerated when the setting
changes. The bake cache key drops `BAKE_IGNORED_FIELDS` (sun, ambient, glow, tilt, resolution,
rings), so moving the viewscreen sun reuses the bake; a material that starts reading one of those
must take it off that list (the test bakes with all of them changed and compares bytes). Checked in
[tests/planet-gl-browser.html](tests/planet-gl-browser.html) (CPU vs GPU with an amplified
difference and a draggable live view; every preset within ~1.5%) and
[tests/planet-bake.mjs](tests/planet-bake.mjs).

**Planet Studio** designs planets on a turning 3D view: the bodies on the left, the GPU live view
in the middle (drag turns it, right/Shift-drag moves the sun angle), the in-game controls on the
right, Export pack / Save image. [planet-studio.js](scripts/planet-studio.js) is the whole studio,
built into any element by `mountPlanetStudio(host, source)`; a **source** is either a free `pack`
(add, remove, rename; a per-browser draft) or a star `system` (that actor's stars, worlds and moons:
names read-only, an import matches bodies by name, **Apply** saves the art).
[planet-studio-app.js](scripts/planet-studio-app.js) is the Foundry window around it, opened by the
star system sheet's **Planet Studio** button, by each body's palette button (opened on that
body), or `game.sta2eToolkit.openPlanetStudio({actor, focusId})` (no actor: the pack). It is the
**only** editor for procedural art: the old Procedural Body dialog (`promptProceduralPlanet`) is
retired. A palette button saves the sheet first, so a row added since the last save has its id;
when the open studio does not list that body it reopens on the current list, unless it holds
unapplied work, which it keeps and says so.
[tools/planet-studio/](tools/planet-studio/index.html) is a dev shell only (export-ignored).

- **It is a window because a page cannot be.** Foundry serves module `.html` files as
  `text/plain`, and The Forge serves them from its asset host, so the first standalone page showed
  its own source. Do not reintroduce a link to a page.
- **The window mounts the studio once** (`_replaceHTML` skips later renders): an ApplicationV2
  re-render would rebuild it and drop the WebGL context and unapplied work. Closing with unapplied
  changes asks first, and `destroy()` releases the context.
- **Apply re-reads the actor and finds the body by id** (`findRecord`), then saves exactly as the
  retired dialog did (`saveProceduralPlanetImage`, `imageLayers`, the flag, and the portrait
  for a star). A system body with no procedural art counts as unsaved. The sheet button
  saves the form first, so the studio opens on what the sheet shows.
- **Bake workers on another origin** (The Forge): a worker script must share the page's origin, so
  `workerScriptUrl` starts it from a same-origin blob that imports the real script (needs only CORS
  on module files). `bakeWorkersAvailable()` probes once with one tiny strip; when workers cannot
  start, bakes run on the main thread, `renderPlanetArt` saves with the CPU renderer instead, and
  the studio drops to Draft detail and says why.

Four more things it rests on:

- **The controls live in [planet-recipe-form.js](scripts/planet-recipe-form.js)**: the markup
  (`planetRecipeFormHtml`), the reader (`readPlanetRecipeForm`) and the wiring
  (`wirePlanetRecipeForm`, which returns `{refresh, setRecipe, setCarried, read}`), moved verbatim
  out of the retired dialog. No Foundry globals: the host passes `randomSeed` and `onChange`.
  It imports planet-generator.js, which must not import it back.
- **`setRecipe` then `read` must give the recipe back exactly** — that is what makes a pack
  import lossless. It sets every named control from the normalized recipe and resets the
  reader's fallback (`initial`), which carries the one field with no control
  (`stellarLuminosity`). Checked for every style in
  [tests/planet-recipe-form-browser.html](tests/planet-recipe-form-browser.html); a new control
  needs a `[name]` matching its recipe key, or a case in `setRecipe`.
- **A pack is recipes, not pixels** ([planet-pack.js](scripts/planet-pack.js), a leaf,
  [tests/planet-pack.mjs](tests/planet-pack.mjs)): `{format: "sta2e-planet-pack", version, name,
  bodies: [{id, name, type, recipe}]}`. `parsePlanetPack` also takes a bare recipe or an array,
  and refuses a newer format version. In a system the studio's **Import pack** fills the bodies
  whose names match and saves nothing until Apply.
- **Turning is preview only.** Saved art always faces forward; the yaw is a shader uniform, not a
  recipe field. Stars and asteroids draw on a 2D canvas laid over the WebGL one, since a canvas
  cannot hold both contexts. **Only one layer may hold a picture**: the WebGL canvas keeps its
  last frame (`preserveDrawingBuffer`), so the CPU path clears it (`PlanetGlRenderer#clear`), the
  GPU path clears and hides the 2D one and bumps `cpuJob` so a late CPU render is dropped, and
  switching bodies blanks both at once. Without that, a planet showed through under an asteroid.

**Plant life by host star** ([planet-plant-life.js](scripts/planet-plant-life.js), a leaf,
[tests/planet-plant-life.mjs](tests/planet-plant-life.mjs)): opt-in **Plant life → Match host star**
on Class M and ocean worlds swaps the palette's vegetation colour (`colors.surfaceLow`, which the
biomes shade forests and grasslands from) for one per spectral class — green under G, blue-teal
under F, olive to rust under K, purple-black under M. It is applied in `normalizePlanetRecipe`, so
every renderer and the bake see it with no other hook. Three rules: the recipe carries `plantLife`
and `hostStar` **only when chosen** (palette recipes keep their JSON and their saved file names);
Customize colors wins; and the Host star control is filled from the system
(`hostStarClassFor`: the world's orbit node, the brightest star under a barycentre, else the
primary) by the studio, but a recipe's own saved `hostStar` beats the system's.

**Surface painter.** Paint mode in the studio brushes five layers onto the planet — terrain
height, dry / lush, ice, clouds, city lights ([planet-paint.js](scripts/planet-paint.js), a leaf,
[tests/planet-paint.mjs](tests/planet-paint.mjs)). Five things it rests on:

- **Paint is recipe data, applied in the shared generator**, so the CPU renderer, the GPU bake and
  both save paths draw the same painted world: height in `createPlanetTerrain` (`elevation` and
  `surfaceAt`), ice and city lights by wrapping their generators in `createPlanetSurfaceSampler`
  (so city and hurricane placement see the paint), clouds on the cloud sample there, dryness in
  the ground material and the biomes through `terrain.paint`.
- **An unpainted recipe has no `paint` key at all** — not null, absent — because saved file names
  hash the recipe JSON and every existing body would otherwise read as out of date. Empty layers
  are dropped, and stars and asteroids drop paint.
- **Sea level and the ice line are calibrated on the unpainted world** (`unpaintedElevation`), so
  raised land comes out of the sea rather than the sea rising to keep its share.
- **Layers are a 512 x 256 lat/long grid of signed bytes, run-length encoded and base64'd**, a few
  KB per stroked layer. Dabs work in true angular distance, so they stay round at the poles.
- **Live feedback is a partial re-bake.** `tilesTouching` picks the 32-texel tiles within reach of
  the strokes (with a margin for relief probes and shadow marches), `bakePlanet({base, tiles})`
  rewrites them in place and `PlanetGlRenderer#updateTiles` uploads just those; one batch at a
  time, ~0.3–0.7 s at 1024. That equals a full bake byte for byte (tested), except for effects that
  reach across the world: rivers re-route around painted height, so height strokes get a full bake
  once painting pauses. The form carries paint through its reader (`setCarried`), because it has
  no control.

**Dust wake** ([ring-dust-wake-vfx.js](scripts/ring-dust-wake-vfx.js)):
- **No socket.** Each client's own `updateToken` hook follows the token's animated
  `mesh.position` and emits puffs only while that point is inside a `planetRing` Region.
- It is **not** gated by `sta2eScriptedMove`, so Impulse glides billow the whole way.
- It emits nothing for a token this client cannot see, so it never reveals a cloaked ship.
- Client setting `ringDustWake`.

### Painted Hull Damage

A second way to draw hull hits, chosen by the world setting `hullDamageStyle` = `painted`
(prototype; `decal` stays the default). It reads **the same `hullDecals` flag** the scorch
decals use, so switching style redraws a ship's existing damage, and the stamp, storage,
clearing and every hook stay in [hull-decals.js](scripts/hull-decals.js). Each hit is painted
into one scalar damage field over the token art ([hull-damage-field.js](scripts/hull-damage-field.js),
a leaf with **no imports**); overlapping hits add, so fire on one spot burns deeper. One number
becomes layers by threshold (`T`): soot, then the torn plating's lit edge, then the inner hull
(procedural decks, ribs, conduits, lit rooms), then open space. A blurred copy of the field is a
height map for wall shading and the shadow under the lip. Heat is a second, additive texture
(glowing tear edges, embers in the decks) plus ember sprites; [hull-damage-paint.js](scripts/hull-damage-paint.js)
builds both textures and sizes them onto the art. Six things it rests on:

- **A hit stores what to paint, never pixels**: `kind` (beam gouge along the shot, bolt
  splatter, torpedo crater with cracks — passed by `_stampHullDecalAt`'s last argument in
  weapon-configs.js), `dir` (direction of travel in the token's local frame), `seed`, and
  `at` / `cid` / `round` for cooling. Every client regenerates the same wound from those.
  Old decal entries paint as torpedo craters, seeded from their position. The flag holds up to
  32 hits; scorch decals still draw only the newest 14.
- **A hit is capped just over its severity's strength**, because noise lifts a crater's centre
  ~40% above it. Without the cap a light hit could hole the hull; with it only a heavy hit or
  repeated fire does. The tests hold that line.
- **Heat cools by round in the combat the hit landed in** (0.3 a round), otherwise over three
  minutes of wall clock, quantised to tenths (`hitHeat`). The textures rebuild only when that
  quantised value, the hits or the art change (`sig`), off `updateCombat` and a 20 s timer for
  warm tokens. A build is ~15–35 ms at the 384 px `FIELD_MAX` (24–30 ms measured on real 1024 px
  ship art in Foundry). "Warm" is the paint's own `warm` flag (any heat left), **never the ticker**:
  a wound at heat 0.2 has no ember spots (they need > 0.25), and when warmth meant "has a ticker"
  it was dropped from the rebuilds and kept a faint glow forever. Found in Foundry, now a test.
- **The paint layer works in field pixels**, scaled onto the displayed art, so the textures,
  embers and field share one frame and ride the container's rotation like the decals. It needs
  no geometry mask: the art's own alpha (read at field size, falling back to the coarse anchor
  grid for video or a tainted canvas) is baked in, and nothing is painted where it is zero.
- **A mirrored token's hits are mirrored into art space** before painting, and the layer is
  flipped back on display — hits are recorded where they landed on screen.
- **The container is `eventMode: "none"`.** It sits above every token on the interactive token
  layer; under PIXI's default `"auto"` its sprites were hit-tested and took the pointer, so a
  damaged ship could not be selected or targeted. Anything else drawn over tokens there needs the same.
- **Unreadable art falls back to scorch decals**, and the ticker runs only while something is
  hot and is removed with the textures on destroy.

**The interior follows the ship's shape** ([hull-sections.js](scripts/hull-sections.js), a leaf
with **no imports**, run once per art image and cached on it, ~80 ms at 384 px). It makes an exact
distance field of the hull (with each pixel's nearest edge point) and cuts the hull into sections
where its **local thickness** jumps — the radius of the largest disc inside the hull covering a
pixel. Each section is classed `disc` / `long` / `block` by elongation and roundness, and the
composite lays the same vocabulary of panels, seams, ribs, conduits and lit rooms out on that
section's own coordinates: a saucer polar (rings, spars doubling outward), a nacelle or pylon along
its axis (frames across, stringers following the taper, a blue core conduit), anything else as
decks running parallel to the outline with frames across its axis. A warm-grey bulkhead marks where
sections meet, and **torpedo cracks stop at it**. Three traps it hit:

- **A watershed of the plain distance field cannot find a saucer.** Seen from above, the saucer's
  distance slides smoothly down its neck onto the secondary hull's plateau with no second peak.
  Thickness has no such slope: every saucer pixel is under its one big disc.
- **Compare thickness across a span (3 px), never pixel to pixel.** Every junction has a fillet
  where thickness slides from the saucer's 83 to the neck's 43 in a few pixels, and no
  neighbour-to-neighbour ratio ever sees that as a step. The absolute floor (`jumpAbs`) stops a
  6 px pylon splitting on its discs' ±1 px rounding.
- **Spars laid out from the nearest edge point break into confetti** wherever the nearest edge
  switches sides, which is the middle of any hull, so a `block`'s frames run across its own axis.

Top-down art only shows what does not overlap: a saucer drawn over its engineering hull with no
step in width is one section. An analysis made for another field size is ignored (plain grid).

Covered by [tests/hull-damage.mjs](tests/hull-damage.mjs) (`--experimental-vm-modules`); the look
is checked in [tests/hull-damage-browser.html](tests/hull-damage-browser.html), served from the
module root.

### Cloaking Device

There are three ways to cloak: the Combat HUD button (`_handleCloakToggle`), the sheet-panel roll (`handleCloakActivateResult`), and the Token HUD Ship Command section. **All three go through `applyCloakEngage` / `applyCloakDeactivateForOfficer`** in [combat-hud-core.js](scripts/combat/combat-hud-core.js). The HUD button used to carry its own copy of the sequence; never give it one again.

**Shields.** Engaging drops them to zero through the same "lowered" state as Lower/Raise Shields (value and max both 0, the pre-cloak value and max saved), so nothing can regenerate them while cloaked. Decloaking restores exactly what was saved.
- The flag `cloakLoweredShields` records that the cloak did the lowering.
- If shields were already lowered by hand before cloaking, the cloak leaves them alone and decloaking does not raise them.
- If they were raised by hand while cloaked, decloaking changes nothing.

**Hit shimmer.** `CombatHUD.applyDamage` calls `broadcastCloakHitShimmer` when the target is cloaked ([cloak-hit-vfx.js](scripts/cloak-hit-vfx.js)).
- The effect is a separate sprite built from the token's own texture on `canvas.tokens`: tinted, with an additive halo, a DisplacementFilter driven by a scrolling tiling noise map, and a flickering ~1.5 s envelope. It shows on every client even though the token stays `hidden`.
- Socket action `cloakHitShimmerVfx` is scene-guarded, with the source token's scene id.
- Teardown destroys the sprites but **never their textures**: the noise map is shared and the hull texture is the token's own.

### Tractor Beam Towing

A towing lock holds the target at a **rigid offset in the host's local frame**: the flag `tractorBeam.tow` (`{lx, ly, drot, delev}`), with the geometry in [tractor-tow.js](scripts/tractor-tow.js), a leaf with **no imports** covered by [tests/tractor-tow.mjs](tests/tractor-tow.mjs). It replaced Token Attacher, which the module no longer uses. `applyTractorBeamLock` captures the offset after its second snap behind the host. The follow is one `updateToken` hook in main.js, run on the active GM only. Three rules:

- **Read final poses from `_source` (`towBox`), never `doc.x`.** Core merges each animation frame into the document's own properties and runs the FIRST frame synchronously inside `_onUpdate`, before the `updateToken` hook — so in that hook `doc.x` is where the host started. Reading it put the target a move behind and made re-anchoring capture a garbage offset; it is also why sizes come from `getSize` (hex grids are not `width × grid.size`). Anything aiming at a towed ship (the beam) uses `towDrawnPose`, since its own document can lag the drawing.
- **The target's pose is computed from the host's new pose alone**, never from deltas. The old follow tracked last positions and drifted under the overlapping steps of an impulse arc; an absolute pose can't. It also swings the target behind the host through every turn.
- **The follow copies the host update's options** (`animate`, `animation`, `teleport`, `sta2eScriptedMove`), so the target glides in step and zone logic still runs once. Its own writes carry `sta2eTractorFollow`; any other move of the target re-anchors the offset.
- Locks without `tow` (made before it existed) fall back to straight behind at `towDist`. Old `usesTA` locks are migrated on `ready`.
- **What you see is a render pin, not the document follow.** The follow lands a GM round trip after the host starts moving, so on its own the target trails behind. [tractor-tow-pin.js](scripts/tractor-tow-pin.js) chains `Token#_refreshPosition` / `_refreshRotation` (like the warp stretch) and draws the target at `towPose` of the host's *animated* document — core merges each animation frame into `token.document`. A host `refreshToken` sets the target's refresh flags. Preview clones are never pinned, so dragging the towed ship still re-anchors it. It is registered before `registerWarpStretch` so the stretch wraps outermost. Covered by [tests/tractor-tow-pin.mjs](tests/tractor-tow-pin.mjs).

### Active GM (assistant GMs)

Some tables seat players on GM-role accounts. [gm-authority.js](scripts/gm-authority.js) (a leaf with no imports) names **the** GM through the world setting `activeGmUserId`, chosen from the badge under the Stardate HUD. Any GM can claim the role or hand it on. When the designated user is offline, authority falls back to the lowest-id connected GM (the old `_isResponsibleGM` rule), so the table never stalls. `_isResponsibleGM()` now delegates to `isActiveGM()`, which re-points every socket gate; `destructible-objects.js` `authority()` follows too.

**Assistant GMs keep every GM tool but are treated as players** in three places:
- **Authority:** the socket handlers and per-round lingering damage run only on the active GM.
- **GM-only whispers:** hazard entry cards, Reveal detail, sweep reports and movement cards go to `activeGmWhisperIds()`.
- **Hidden information:** shrouds and obscured zones apply to assistant GMs, and cloaked (`hidden`) tokens are screened from them unless revealed. This is table etiquette, not security.

Code gating *GM tools* should keep checking `game.user.isGM`. Code gating *authority or secrets* should use `isActiveGM()` — **never core's `game.users.activeGM`**, which ignores the badge (it picks by role, then id). `trek-fx.js` and `interior-prefab-scene.js` carry an inlined copy of `isActiveGM` instead of importing it, because their tests link them with no dependencies — keep those copies in step with `gm-authority.js`.

React to a change through the `sta2eActiveGmChanged` hook (fired from the setting's `onChange`), not `updateSetting`: the first write in a world *creates* the Setting document and fires only `createSetting`, so an `updateSetting` listener made the switch look ignored until someone reconnected. `setActiveGM` relays the write over the socket (`setActiveGm`) when the clicking GM lacks core's `SETTINGS_MODIFY` permission, which a world can deny to Assistant GMs.

### Procedural Interiors: Habitat Runs

The `habitat` deck architecture ([interior-habitat.js](scripts/interior-habitat.js)) builds an
**encounter slice**, not a whole deck: a passageway running edge to edge with an isolation door
near each cut end, an outboard row of cabins and window rooms, an inboard row of support rooms,
a lift bay and a branch corridor. Each lift is a bare circular car with its own door, 3 squares
across (`LIFT_RADIUS`), so a 2 × 2 block of tokens fits inside. The shared lift test caps other
plans at 2.5 and habitat at 3.1. Small crew cabins (single, junior-officer pair) also go inboard,
where they get no windows; family cabins and suites stay on the hull. It returns early
from `generateInterior` and classifies its own edges.

A cabin is **one `quarters` room, not one room per section.** Living, bed, closet, head, study and
the private hall are partitions with native doors inside it (`architecture.type ===
"habitat-cabin"`), the same mechanism the measured cabins use. That is load-bearing: the shared
generation tests require the non-corridor room kinds to equal the selected palette exactly, and
require every `quarters` room to carry `architecture.bathroom`, `livingPolygon` and `furniture`.
Escape pods are `corridor`-kind alcoves (`pod: true`) for the same reason.

Six things it rests on:

- **Every room is a rigid rectangle on a chord.** Outboard rectangles diverge going outward and
  leave thin structural ribs at the hull; inboard ones converge, so `inboardGap` opens a sliver of
  wall mass between them. Nothing is ever fitted into a wedge. The radius grows with the slice
  length (`target * 2.4` floor), so a slice stays a gentle bow.
- **Cabin layouts are section lists** (`HABITAT_CABINS`). Each closet belongs to the adjacent
  bedroom not already served, so two bedrooms put their closets back to back between them. Cabins
  with several rooms sharing a head get a private hall on the corridor side; the bedrooms, study
  and head open off it. Walk-through cabins put every internal door on one door line. Junior officers' quarters have no closet rooms: bed, shared head, bed. Consecutive cabins
  alternate direction so heads meet heads.
- **A head is at least 1.6 squares wide** (shower, toilet and sink on the wet wall at the cabin
  end, where it backs onto the next head), and every door is at least 1.1 squares long. The
  tests enforce both.
- **Exact doors and windows are inserted vertices.** A cabin's entry door and its hull windows are
  extra points on its polygon edge. `interiorEdges` T-junction-splits the neighbouring corridor at
  them, and the matching sub-edge is marked `exactDoor`/`exactWindow` by key.
- **Corridor pieces must meet on a real shared vertex.** `anchor()` snaps each cut (isolation
  doors, open map ends) to the nearest vertex in each boundary line. Without it, a room corner
  that rounding left a hair inside the cut was deduplicated away, and the end piece came out
  disconnected.
- **`interiorEdges` is passed in, not imported**, which keeps this module out of
  `interior-layout.js`'s import graph.

### Procedural Interiors: Jefferies Tube Networks

The `jefferies` deck architecture ([interior-jefferies.js](scripts/interior-jefferies.js)) is
crawlways only. A randomised Prim tree over a lattice (uneven 6–8 square spacing) plus a few loop
links; **every node is an octagonal junction** (`jefferiesOctagon`, flat faces toward all eight
compass directions), so a tube running orthogonally or at 45° always meets a face squarely. Four
rules it rests on:

- **A diagonal is only allowed across a square cell**, and at most one per cell, so diagonals
  never cross and always hit a diagonal face.
- **The face (1.45) is wider than the tube (1.2)**: tube ends land inside a face, never on an
  octagon corner, and `interiorEdges` T-junction-splits the face at them. Tests check both numbers.
- **Dead ends are ladder access points** (`access: true`). Two boundary nodes get a short tube to
  a hatch onto a `corridor`-kind "Deck access" stub whose far edge is an open map cut. Every
  tube has a door at each end: a `hatch` edge marked `exactDoor`, so it spans the full 1.2-square
  tube width (a one-square token passes) and still draws the hatch markings.
  `interiorWallSegments` carries `hatch: true` through on an exact door for this.
- **Straight tubes (`tube: true`) tile the `jefferies` asset** (`assets/interiors/jefferies-tube.png`, an
  opaque 1536 × 1024 tile that repeats top to bottom), turned onto the tube axis and stretched across
  its width. The renderer embeds it only when the map has tubes, since it is ~2 MB as a data URI.
  The curved service crawlways of the hull-section plan keep the drawn style.
- **It ignores the room palette.** The shared palette tests exempt this plan explicitly, and the
  generator dialog disables the room-type choices for it. Do not "fix" either exemption.

### Region Curve Tool

A **Curve** tool on the Regions toolbar, beside Polygon: click control points and
get a smooth closed outline that passes *through* every one of them, for the
curved viewscreen cut into a bridge map, a nebula boundary, a debris-field edge.
[region-spline-tool.js](scripts/region-spline-tool.js) is the whole feature;
[spline-geometry.js](scripts/spline-geometry.js) is the maths, a leaf with no
imports.

**Core's shape drawing is driven by data, not by tool name, and that is why this
is ~90 lines rather than a reimplementation of the Regions layer.**
`ShapeLayerMixin` branches on `interaction.shape.type === "polygon"` and seeds
the shape from `ui.controls.tool.shapeData`, so a tool declaring
`creation: true, shapeData: {type: "polygon", …}` inherits click-to-place, the
rubber-band point, right-click-to-undo-a-point, double-click-or-click-the-first-
point to close, Escape, vertex snapping, the Hole toggle and the
add-a-shape-to-the-selected-Region path for free. The module supplies only a
curve in place of the raw click list. Two facts from core make that safe: a
polygon shape's `points` has `min: 4` and **no maximum and no integer
constraint**, and polygon `_createControlHandles` emits only
translate/scale/rotate — never one handle per vertex, so a 60-point curve does
not litter the canvas with 60 handles.

Five things the implementation rests on:

- **`_updateDragPreview` is the only seam that matters.**
  `PlaceablesLayer#_commitDragLeftDrop` creates the document from
  `interaction.preview.document`, *not* from `interaction.shape`, and
  `_updateDragPreview` is the only thing that copies one into the other — so
  patching that single method covers both the live preview and what gets saved.
- **The patch SWAPS a splined stand-in in for the duration of the core call; it
  must never write the curve onto `interaction.shape`.** Core appends the next
  click to that same points array, so overwriting it destroys the control-point
  list after the first click. The raw shape is restored in a `finally`.
- **`_commitDragLeftDrop` needs its own patch, and only for one branch.**
  Drawing while a Region is selected takes core's multi-shape path, which writes
  `{shapes: preview.document.toObject().shapes}` — **shapes only, flags
  dropped** — so the stamped control points would vanish on the single most
  common way of adding a second curve.
- **The stamp is rewritten on every click, not appended to.** `_updateDragPreview`
  fires per click, and `raw.points` carries the trailing rubber-band point until
  `_onDragLeftDrop` slices it off and refreshes one last time. Each call pops its
  own previous entry, so the surviving stamp is the one made from the final
  control points.
- **Stored control points are matched back to a live shape by REGENERATING and
  comparing, never by shape index.** An index breaks the moment a shape is
  deleted or reordered. `sameOutline` tolerates a centroid offset, so a dragged
  Region still matches and the rebuild re-anchors the controls onto its new
  position; it deliberately does *not* tolerate the scale or rotate handles,
  where a transformed shape simply stops matching and reverts to being an
  ordinary polygon. The Region Config panel says so rather than failing silently.

The curve is a **closed centripetal Catmull-Rom** (alpha = 0.5), the same knot
spacing as `_catmullRomPoint` in [ship-vfx-anchors.js](scripts/ship-vfx-anchors.js)
and for the same reason — uniform spacing bows and overshoots on unevenly spaced
points, which hand-clicked points always are. It is duplicated rather than
imported: that module is heavy, its curve is *open*, and it works in `{x, y}`
objects where a Region shape wants a flat array. Two numbers worth knowing:
sampling is **adaptive** (spread by span length against `canvas.grid.size`, so a
map-wide span gets more points than one shorter than a grid square, capped either
side), and the Hermite tangents are **clamped to the shorter of the two chords
meeting at each point** — centripetal spacing removes cusps within a span, the
clamp covers the tight zigzags and near-duplicate clicks it does not. Measured:
six clicks on a circle give an outline within 2.5% of true, where a straight
hexagon dips 13%.

### Spawn Window

GM-only token spawning lives in one draggable LCARS console (`Shift+B`, DOM id `sta2e-spawn-window`) with a tab per spawner — **Transporter, Ships, Q**. [scripts/spawn-window.js](scripts/spawn-window.js) owns only the chrome: a gold bar across the top and the bottom, a **central control rail** rising between them that carries the tab keys and the tab's action keys, and a content column either side, under the module's usual floating-panel header strip (title + close, as `scene-warp-panel.js` builds it). The header and the top band are both drag handles, clamped via `hud-position.js`; the grabbing cursor is flagged on the root so whichever one was grabbed shows it. The header names the **window** and the artwork's title cap names the **active tab**, so neither repeats the other. **The two bands are not drawn in CSS.** Each is artwork (`assets/spawn-frame-top.svg`, `-bottom.svg`) worn as a `mask-image` with `var(--sw-primary)` painted through it — the same trick the bridge-station glyphs use in [lcars-action-ring.js](scripts/lcars-action-ring.js), and the reason hand-drawn chrome still recolours per era instead of needing one export per theme. Reconstructing those LCARS curves in `border-radius` was the wrong tool; every correction meant re-deriving geometry from a picture.

Four things that follow, all easy to break:

- **The art is an Inkscape document wrapping a transparent PNG.** There is no path in it to give a fill, so `currentColor` can never work on these files — and does not need to. A mask reads the alpha channel and ignores colour, so the export is used exactly as it comes out of Inkscape. Do not "fix" the files to be tintable.
- **The mask is on `::before`, not on the band.** A mask clips an element's children too, and the top band's children — the title label and the stardate — sit in the gap the artwork deliberately leaves in its bar (`x 730..880`), where the mask is transparent. Masking the band itself erases them.
- **The column positions come from the art, not the other way round.** They were measured out of the PNG's alpha: left column `0..421`, rail `426..495`, side column `500..532`, right column `537..899` at the 900px width the art was drawn for. The left column is therefore a **fixed** `--sw-col-left`, not a `1fr` twin of the right — the painted rail is not centred, and two equal fractions put the keys ~30px off it. Re-exporting the art means re-measuring these.
- **`--sw-rail-stack` and `--sw-rail-side` need `min-width: 0`.** They are flex items, which default to `min-width: auto`, so the longest unbreakable label (`TRANSPORTER`) propped the stack open past `--sw-rail-w` and shoved the side column off the painted rail. That 70px rail is also why tab keys carry no icon.

`--sw-top-h` / `--sw-bottom-h` must match the art's viewBox height (84 for both), and `--sw-cap-*` / `--sw-meta-right` the slot it leaves for the title. Each tab registers a descriptor with `registerSpawnTab({ id, label, icon, meta, styles, buildHTML, wire, onActivate, buildActions })`; panels stay mounted and toggle with `hidden`, so every queue survives a tab switch. Rail tab order is the import order in `main.js`. `openTransporter()` / `openShipSpawner()` / `openQSpawner()` are thin wrappers that open the window on their tab, so old call sites (toolkit widget, Combat HUD Beam button) are unchanged.

Shape lives in [styles/spawn-window.css](styles/spawn-window.css) and markup helpers in [scripts/spawn-chrome.js](scripts/spawn-chrome.js) (`swColumns`, `swPanel`, `swGrid`, `swField`, `swSelect`, `swInput`, `swKey`, `swDeco`) — the same **shape in CSS, colour inline** split the card stylesheets use. All three tabs emit only `.sw-*` classes; there is no per-tab skin and no per-era bespoke stylesheet, only `[data-theme]` blocks tuning radii and two decorative colours. Two rules the renderers must keep: **no inline `border-radius` and no inline `display`** (inline beats any selector and would put the element out of reach of those blocks), and the one colour a caller may set inline is the accent, on the single custom property **`--sw-a`**.

Four things the chrome depends on:

- **`buildHTML()` must return exactly two children** — `.sw-col--left` then `.sw-col--right` (use `swColumns()`). The chrome injects its rail *between* them, so the panel is the three-column grid. The alternative — chrome-owned column containers — would hand each tab two disjoint roots and break every `panel.querySelector` in the three tab files.
- **`buildActions()` returns an array of `.sw-key` elements and must not emit a Close key** — the chrome appends one to every rail itself. `api.refreshActions()` rebuilds them (it is what the transporter and Q call after a buffer change).
- **The height cap is on `.sw-body`; the scrolling is strictly inside `.sw-col`.** The rail is a grid sibling of the columns, so it stretches to full body height for free. Putting `overflow` on `.sw-body` or on the panel would scroll the rail away with the content — the problem `task-maker.css` paints its spine as a background to avoid.
- **There is no `width` on the descriptor.** One `--sw-width` for every tab is what stopped the window jumping on a tab switch.

**All panels are mounted at once**, so anything shared must be addressed by class within a scope element, never by document id. Each panel also carries **its own rail**, so the tab keys exist once per panel — which is why `activate()` sets `.is-active` across every rail rather than just the visible one.

Placement is shared: [scripts/spawn-picker.js](scripts/spawn-picker.js) has the canvas pickers (`awaitCanvasClick`, `pickFormationCentre`, `pickIndividualCentres`, `pickHeading`, `centreToTopLeft`) and PIXI v7/v8 shims. `pickSpawnCentres()` is the whole Spawn Location branch in one call — pads, region fill, or click — and is what a tab should use rather than reimplementing it. **Everything works in centre points**; `centreToTopLeft` plus `protoHalfSize` converts to the top-left a TokenDocument wants. Formation geometry stays in `spawn-patterns.js`. The drag-actors-in queue widget is [scripts/spawn-queue.js](scripts/spawn-queue.js) and the hold/restore buffer is [scripts/spawn-buffer.js](scripts/spawn-buffer.js), keyed by setting so the transporter's pattern buffer and Q's hold buffer never share state.

**Queue presets** ([scripts/spawn-queue.js](scripts/spawn-queue.js), covered by [tests/spawn-presets.mjs](tests/spawn-presets.mjs)) are toggle keys on a queue row, stored on the entry (`squad`, `cloak`) so they survive a tab switch. **Squad** shows only while `squadRules` is on, for an unlinked actor `squadKindOf` accepts, and counts only with two or more copies (`entrySquadId`). **Cloak** shows only in a queue built with `buildQueueHTML({cloak: true})` — the Ships tab — and on an actor with a cloaking device. Every tab passes its items through `applySpawnPresets(data, item)` before `createEmbeddedDocuments`, which writes the squad flag and, for a cloaked ship, `hidden: true` — so the ship is hidden from the moment it exists. The Ships tab then skips the warp arrival (a flash would give it away), creates it at alpha 1, and calls `applyCloakEngage(…, {announce: false, instant: true})`: the same engage as every other route (invisible, hidden, shields lowered and saved for the decloak) with no shimmer, sound, pause, card or squad fan-out. Restoring a buffered group carries no presets.

**Spawn Location** has three kinds, parsed by `parseLocation()` in [scripts/spawn-regions.js](scripts/spawn-regions.js) and offered by the shared `buildLocationOptions()`:
- `canvas` — click to place, `[Q]` cycles pattern.
- `pads:<group>` — **one token per Region flagged as a spawn marker.** Regions are flagged in their own config (`flags.sta2e-toolkit.transporterPad`, with an optional `flags.sta2e-toolkit.padGroup` name), injected by [scripts/region-pad-config.js](scripts/region-pad-config.js) using the same native-form-path trick as `zone-token-config.js`. Markers are used in natural-sorted Region-name order ("Pad 1".."Pad 10"), unnamed ones last. All or nothing: fewer markers than queued tokens is an error that places nobody. Never grid-snapped — the marker is where the GM drew it.
- `region:<id>` — fill one Region's grid spaces, centre-outward, footprint-checked. Grid-snapped. Pad-flagged Regions are excluded from this list.

**Q tab** ([scripts/q-spawner.js](scripts/q-spawner.js)) is the transporter without the in-fiction limits — no six-pattern cap, no emitter types — plus a **Q Flash Move**: select tokens, click once, and the whole group is translated by one offset, keeping its shape. The actions that operate on tokens already on the canvas — Flash Move, **Flash Kick**, Snap Out + Hold — live in [scripts/q-actions.js](scripts/q-actions.js) rather than the tab, because the Token HUD needs them too ([scripts/q-hud.js](scripts/q-hud.js) is the toolkit menu's Q section, GM-only, with **no actor-type gate** — unlike the Ship Command section it is offered on every token). `resolveQTargets(token)` is the shared rule for what they act on: the current selection when the HUD's token is part of it, otherwise just that token.

**Q Flash Kick** throws tokens across the scene: the flash fires *behind* them (opposite their heading), then they lurch away, tumble, fade, and land as far along that heading as the scene rect allows. Aim comes from `game.user.targets` if anything is targeted, otherwise `pickHeading`. Two rules the implementation depends on, both easy to break:
- The flight is a stream of `document.update` waypoints, so **it needs no socket action** — Foundry replicates position, rotation and alpha to every client itself. Only the flash and screen wash broadcast, and they do that themselves.
- Intermediate waypoints carry `sta2eScriptedMove: true` and **the final one deliberately does not** — [main.js:2542/:2572](scripts/main.js) skips zone BFS, cover and movement-log work on flagged updates so it all runs exactly once, at the landing point.

Spin is floored to whole turns and clamped so no single waypoint rotates more than ~150°, because Foundry tweens rotation along the shortest path and a larger step visibly spins backwards. The token lands at its **original** rotation — the tumble is theatre, not a change of facing. Its look is [scripts/q-vfx.js](scripts/q-vfx.js): a white screen flash (broadcast as `qSceneFlashVfx`, scene-guarded) plus the `qFlash` warp style at each token. The screen flash is deliberately **a DOM overlay sibling to `#board`, not a PIXI object** — inside the canvas it would be composited under lighting, weather and overhead tiles, and would stop at the scene edge when zoomed out. As a sibling of the board canvas it covers the viewport at any zoom and still passes under Foundry's UI chrome. It animates with a CSS transition, so it needs no animejs. That style carries two fields no other style uses — `hidden` keeps it out of every style picker (`getWarpEffectStyleOptions`, the Ship Spawner's Arrival Effect list), and `whiten` makes `_webmFlash` desaturate the clip, because sprite tint multiplies and so cannot turn the blue warp flash white. All Q timing comes from `getWarpFlashTiming("qFlash")`, never the `WARP_*_MS` constants. Its sounds and flash size are tuned in **Settings → Sounds & Animations → Q** ([effect-config.js](scripts/effect-config.js) `qSpawner` tab); every sound row in that menu has a ▶ button that auditions the typed path locally. The Q panel emits only the shared `.sw-*` classes and registers no styles of its own.

### Travel Environments

**What the ship is flying through**, shared by the Warp Viewscreen and Scene Warp
below. [viewscreen-environments.js](scripts/viewscreen-environments.js) is a
frozen registry modelled on `WARP_EFFECT_STYLES`. Five **volumes** you fly
through — `warp`, `nebula`, `ionStorm`, `asteroid` — four **tunnels** you fly
down — `transwarpConduit`, `slipstream`, `wormhole`, `subspaceVortex` — and
`static`, a screen state. The tunnels and `static` are viewscreen-only: a vortex
is something you look *down* and TV static on a tactical map means nothing.

**Neither camera changed to make this possible, and that is the point.** A
particle at `(x, y, z)` marching toward the near plane and projecting to
`vp + (x/z, y/z) * FOCAL` describes flying through a cloud bank or a rock field
exactly as well as it describes warp, and Scene Warp's depth bands are the same
story from another angle. What differs is the *material*: texture, blend mode,
whether it smears, whether it grows as it approaches, whether it tumbles, how
many. So an environment is a table entry, not a code path.

Five rules the registry lives by, all easy to break:

- **It imports nothing, and must not start.** The panels read labels without
  pulling PIXI into a DOM module, and [scene-warp.js](scripts/scene-warp.js)
  carries an environment id while staying the leaf the weapon-firing path needs.
  Textures are named by **string key**; each renderer owns its own key-to-builder
  switch, which is what keeps the table free of PIXI.
- **Every particle number is a MULTIPLIER over the renderer's own tuned constant,
  never an absolute.** The viewscreen's `WARP_STRETCH` is 8 and Scene Warp's is
  6.5 for a documented reason; a descriptor supplying an absolute flattens that
  distinction. `stretchMul: 1` means "whatever this surface already decided".
- **`warp` is the identity element.** Every multiplier 1, `defaults` equal to the
  pre-existing schema initials. A viewscreen or scene that has never heard of
  environments must render exactly as it did before. This is verifiable: drive
  both renderers against a `git worktree` of the previous commit under a seeded
  PRNG and diff the sprite tree. Doing exactly that is what caught `warp` gaining
  a haze blob, a wash and a flash sprite on the Scene Warp surface.
- **`stretchMul` and `tumbleDeg` are mutually exclusive.** A sprite has one
  rotation and the two want it for different things — a smear points along the
  direction of travel, a tumble spins about the particle's centre. Both renderers
  branch on `stretchMul > 0` and honour exactly one, so an entry setting both
  silently loses its tumble.
- **Clouds are procedurally textured, not gradient stacks.** `buildCloudTexture`
  lays overlapping soft lobes (a single radial gradient reads as a glowing ball —
  a light source, not a volume of gas) and then **carves fBm noise through the
  alpha**. The lobes alone are smooth, and a smooth blob scaled to a couple of
  hundred pixels is a thumbprint on the lens; the noise is what cuts the
  filaments and density variation the eye actually reads as gas. `contrast` is
  the exponent on it — raising it thins the sparse regions faster and leaves
  ragged wisps, which is most of the difference between `cloud` (nebula) and
  `stormCloud` (ion storm). ~5 ms per texture, ~20 ms for a set of four, one-off
  at attach. `getImageData` is wrapped — a tainted or stubbed canvas falls back
  to the lobes rather than failing to build.

- **Three separate things made clouds read as "rotating noise discs", and all
  three had to go.** Worth knowing, because each is easy to reintroduce:
  1. **The rim guard was doing the shaping.** It started at 0.55 of the radius,
     which forced the alpha onto a circular falloff whatever the noise did. It
     now starts at 0.88 and exists only to stop a square edge; the silhouette
     comes from the lobes and the noise.
  2. **Circular lobes.** However irregular their arrangement, a pile of circles
     still has a roughly circular hull, so `_blob` draws each one **elliptical
     and freely rotated**, and the angles are stratified so a few lobes cannot
     all land on one side.
  3. **Rigid-body spin.** Gas does not rotate as a solid, and the eye knows it —
     `tumbleDeg` went from 8/14 to 1.8/3.2, slow enough to register as drift.
     What replaces it is `aspect` (per-particle area-preserving eccentricity,
     rolled at seed) and `churn` (a slow billow on alpha and one scale axis).

  Lobe layout was **swept, not guessed** — `spread`, `lobeMin/Max` and `lobes`
  are exposed as options for exactly that. The trade is raggedness against
  coverage: scattered lobes are lumpy but break into separate puffs, tight ones
  fill the sprite and merge into a disc. The current values hold ~30% coverage at
  ~20% off-round for the nebula and ~21% at ~49% for the storm. Coverage matters
  more than it sounds: an early version reached only 0.72 of the radius and,
  after the noise ate the faint tail, covered ~15% of the texture — so every
  cloud rendered at roughly a third of its configured size, with the rest paid
  for as transparent fill.

- **`features` is the most important number in the cloud, and it is a cell count,
  not a frequency.** `_fbm` samples a 64-cell lattice, so passing a plain
  frequency of 1 spans all of it and puts the coarsest feature at 192/64 =
  **three pixels**, with every later octave below the pixel grid contributing
  nothing but grey. That is not cloud structure, it is speckle, and it is exactly
  what "too tightly compact" looks like. `features: 3` gives octaves of 64/32/16/8
  px — an actual fractal spread. The domain warp has to be coarser still (~2
  blobs across the sprite) or it jitters each pixel independently and adds grain
  rather than shearing anything.

- **The field's brightness is measured, not eyeballed.** `saturation.mjs` in the
  scratchpad sums every sprite's `alpha x on-screen area x its texture's own fill
  factor` over the region area, giving a mean additive alpha — roughly how many
  full-strength layers stack on a pixel. Under ~0.2 reads as too thin, over ~1.0
  saturates into a flat wash. Nebula sits at ~0.6, the storm at ~0.2 (it has
  lightning and a wash on top). This is worth re-running after any change to
  count, size or alpha, because the intuition is bad: the first saturated build
  measured 2.5, and **96% of it was the haze, not the clouds** — the haze sizes
  from the region's long edge, so a `scale` of 1.5 meant single blobs over 2000px
  wide on a 1150px viewscreen, while the clouds underneath contributed 0.07 and
  were effectively invisible. Only `warp` still uses a big-blob haze, and that is
  the deliberate single static sprite it has always had.

- **Trade cloud count for alpha, not the reverse.** Overdraw cost is the sprite
  *rect*, not the light it emits, so fewer brighter clouds give the same reading
  for measurably less fragment shading. The fill factor barely responds to the
  noise settings (the lobes limit it), so `alphaNear` and `sizeMax` are the real
  levers on visibility.

- **A tunnel is a seeding shape, not a camera.** Transwarp conduits, slipstreams
  and wormholes are not volumes you fly through but **walls wrapped round the
  axis** — and the pinhole camera draws one with no changes at all. Seed `(x, y)`
  on a ring instead of in a box and with `r` fixed while `z` falls, the projected
  radius `r * FOCAL / z` grows: the wall rushes outward past the viewer and the
  untouched centre is the hole you look down. The smear, recycle, depth fade,
  palette and pooling all carry over, and the smear runs along the direction of
  travel, which for a ring *is* the radial direction — so wall striations fall out
  free. `shape` defaults to `"box"`, which is what keeps every environment that
  predates tunnels untouched; the identity A/B proves it.

  Four things the tunnels rest on:
  - **The aperture is the phase ramp.** `open = APERTURE_MIN + (1-APERTURE_MIN) *
    ramp` scales the whole tube radius, so entering blooms it out of a point and
    dropping out collapses it — with no new document field, no timer and no
    socket, and a client joining mid-transit lands at the right dilation like
    everything else here. `APERTURE_MIN` is **not** cosmetic: at a true zero the
    entire pool projects onto one pixel and a few hundred additive sprites stack
    into a blinding dot. The layer alpha fades with the ramp for the same reason.
  - **`swirl` rotates the CONTAINER, never the sprites.** A sprite's one rotation
    is already claimed by the smear — the same conflict that makes `stretchMul`
    and `tumbleDeg` exclusive. A container roll is one property write per frame
    *and* correct: a child at local `P` with rotation `angle(P̂)` maps to world
    `angle(P̂) + R = angle(R·P̂)`, so every streak stays radially aligned as the
    wall turns. It pivots on the vanishing point (pivot == position is identity),
    set on attach/refresh rather than per frame, and a box environment resets the
    transform so switching away from a tunnel cannot strand the pool rolled over.
  - **`depth` is resolved before the projection**, because the flare needs it. For
    a box environment the multiplier is exactly 1 and the projection is unchanged.
  - **Watch `ENV_POOL_MAX`.** It clamps at 400, and a tunnel wall wants to read as
    continuous, so `density * countMul` can easily exceed it — at which point the
    cap silently swallows the GM's Wall Density slider *and* any retuning of
    `countMul`. Two of the four were clamped when first tuned, which is why
    lowering their counts changed the measured brightness by nothing at all. Keep
    every environment's product under 400.

  - **A conduit wall is thick vapour, not a bundle of hairlines.** The first pass
    drew crisp striations against black and read as wire. The reference look is
    broad luminous plumes with brighter threads *in* them and haze filling the
    volume between — so the two conduits take the `wisp` texture (a soft body with
    a bright spine, broken into filaments by fBm), triple their `wall` depth, and
    switch their ambient haze on. Plumes carry far more light than hairlines: the
    wisp's fill factor is ~0.13 against the cloud's ~0.046, which put both
    conduits over 1.0 and flat until their cross-section and alpha came down.
    Brightness is trimmed by **size and alpha, never by count** — fewer plumes
    breaks the wall's continuity, which is the thing that reads as a tunnel.

  What separates a tube from a box, measurably, is the **ratio of the closest
  projected particle to the median** — boxes 0.02–0.09, tubes 0.20–0.35, with no
  overlap. A tube cannot seed anything near its own axis, so its floor stays a
  real fraction of its median; a box seeds right through the middle. The ratio is
  scale-free, which matters: two earlier metrics both had to be thrown away.
  Counting particles near the centre fails because perspective crowds any wall
  inward — once the conduits gained thick walls their near-centre density
  overtook the nebula's outright. An absolute pixel floor fails because it is
  calibrated to one wall thickness. Pool the samples over several attaches, too:
  a 67-particle snapshot is noise.

- **`speedMul` is the only lever on longevity.** A particle's whole life is one
  traversal of the depth range, so nothing else changes how long it stays on
  screen. Clouds run at a third of the star speed and therefore last three times
  as long — at parity they flicked past and never read as volume at all.
  Honoured by both surfaces (the viewscreen scales `envSpeed`, Scene Warp scales
  the band `step`).
- **The ion storm is cells, not particles.** It drew a field of small fast motes
  first and that was wrong: a scatter of discrete dots reads as confetti rather
  than weather, and it left the bolts flashing over nothing. Cells give the
  lightning something to be *inside*, and the storm's violence then shows as
  churn and contrast rather than as count. Its glow is 0.8, not the motes' 1.2 —
  a big additive sprite under a strong glow blooms into a flat wash and loses
  exactly the structure the texture just bought. The `mote` texture key is still
  supported with no current user.
- **`haze.surfaces` exists on `warp` and nowhere else.** That blob *is* the
  viewscreen's old `_syncNebula` sprite, reproduced exactly (count 1, driftRate
  0, 0.2 alpha, 1.7× the long edge); the top-down field never had one, so drawing
  it there smears lilac over every map that only ever asked for plain warp. Every
  other environment omits the key and is hazy from both angles.

**The thirteen look fields are reused and relabelled, not duplicated.** `density`
reads "Cloud Density" under a nebula and "Rock Count" in an asteroid field, via
`environmentFieldLabel`. That is what keeps the schema and both panels from
tripling. Only five fields were added: `environment`, `intensity` (how strongly
the environment asserts itself — pool size, haze, wash, storm violence, static),
`starMix` (how much of the ordinary starfield survives behind it), and the two
overlay fields `interference` and `lightning` (below).

**Two capabilities are overlays rather than environments,** and they share one
shape: a thing an environment can own *intrinsically* or have switched on over
it by a 0–100 field. Both resolve through a helper returning a single
`{ spec, strength }`, so no renderer branches on which source is in play, and in
both cases **the environment's own always wins** — the field is *ignored* rather
than compounded, and the panels hide it there.

| field | helper | shared spec | owned by |
|---|---|---|---|
| `interference` | `environmentGrain` | `INTERFERENCE_GRAIN` | `static` |
| `lightning` | `environmentStrobe` | `IONIZED_STROBE` | `ionStorm` |

`static` answers "the screen is dead" and `interference` answers "the screen is
breaking up *while* something else is on it". `ionStorm` answers "this is a
storm" and `lightning` answers "this place is charged" — an ionized nebula, a
charged debris field. Naming each spec once and having the owning environment
reference it is what stops the two copies drifting: lightning in a nebula at 100%
is exactly the storm's lightning, over a nebula. The strike takes its colour from
the environment's accent, so violet lightning in a violet nebula falls out free.

Both fields are **live look fields**, so their layers build on first need rather
than at attach — the grain sprites from `_syncGrain`, the bolt pool from
`_tickStrobe`, and on Scene Warp the whole discharge from `_ensureStrobeLayers`.
Neither may cost a reattach, and neither breaks the create-once rule: the parent
containers are made up front and never move, so appending to them reorders
nothing. `strength` scales flash alpha, shake *and* strike rate together, so one
control is one idea.

Four more things interference rests on:

- **`environmentGrain(env, interference, intensity)` resolves both sources to one
  `{spec, strength}`,** so no renderer branches on which of the two is in play —
  and the environment's own grain always wins, which is what makes the field
  *ignored* on Signal Loss rather than compounded with it.
- **The grain sprites are built lazily, on first need.** Interference is an
  ordinary look field draggable off zero at any time, unlike an environment
  change, which forces a reattach. This does not violate the create-once rule:
  the sprites go inside `grainLayer`, which *is* created up front and never
  moves, so appending to it can reorder nothing.
- **It suppresses the dark gate.** A GM who has deliberately broken the screen
  wants to see it break, not see it switched off because the ship is parked with
  drift off — the same argument as `restAmbient`, from the other direction.
- **The hiss needs its own loop slot.** `_loops` is keyed `uuid|slot`
  (`env` / `interference`), because a screen breaking up at warp should hiss
  *over* the warp rumble rather than instead of it. Keyed by uuid alone — as it
  was while Signal Loss was only ever its own environment — starting one silently
  orphaned the other, leaving a sound playing with no handle to stop it. A phase
  change stops only the `env` slot: a broken screen does not un-break because the
  ship slowed down.

**Changing environment is structural** — it swaps textures, blend modes and which
layers exist — so both renderers take the one branch that reattaches wholesale
rather than keeping a list of which fields matter. Both attach functions are
already idempotent, which is what makes that a single line. The **panels** write
the environment's `defaults` in the same update as the id, so picking one gives a
tuned look; the behavior sheet's raw dropdown deliberately does not, and a Reset
to Environment Defaults button covers that case.

**Sounds are generated from the table**, so adding an environment is a one-file
change: `settings.js` registers three keys per entry and `effect-config.js`
builds three rows, both by walking `ENVIRONMENT_ORDER`. `warp` names the three
keys that predate the table (`sndWarpViewscreenEnter/Exit/Loop`) so nobody's
configured audio breaks, and every other environment falls back to them when its
own slot is blank. Scene Warp still has no sounds of its own.

`restAmbient` means an environment keeps running at ramp 0 with drift off — a
storm does not stop crackling when the engines do. **It is honoured on the
viewscreen and deliberately not on Scene Warp**, where it would mean a scene
merely *configured* for a storm never releasing its ticker; there, `drift` is how
a GM asks for persistence.

### Warp Viewscreen

A starfield that plays **inside a Region's outline**, so a viewscreen or window painted into a bridge map can show warp. The GM drives the three beats — enter warp, stars streaming by, drop out — from a floating panel. It also draws the other travel environments above; the type id stays `sta2e-toolkit.warpViewscreen` (changing it would orphan every existing behavior), only the display label in `lang/en.json` broadened to "Viewscreen".

**The layers are sub-containers, and the two particle pools have one each.**
Bottom to top: `backdrop → image → haze → stars → environment → wash → image → grain → bloom`. The image appears twice because it is one sprite with two possible parents (see **Backdrop images** below).
Before that, star sprites were appended straight onto the root and only landed
above the fixed layers by accident of call order; with a container each, a pool
resizes without any re-append reordering anything — which is the create-once,
toggle-`visible` invariant made structural rather than merely observed. Two
consequences: the **GlowFilter moved off the root onto the star layer** (an
asteroid field draws on normal blend and must not be glowed, and a root filter
would catch it), and the **wash sits above both pools**, because painted
underneath it would tint the backdrop and nothing else.

The **shake** is one term at the projection (`vp.x + shakeX`), decayed
exponentially in `dt` and only ever *set* by a lightning strike, never added to,
so repeated strobes cannot accumulate.

**Lightning** is the ion storm's `strobe.bolt` block, drawn by both renderers.
One strike is a discharge glow and one to three bolts sharing a single strike
point, so the flash always sits *on* the lightning. Five things it rests on:

- **`buildLightningPath` displaces sideways rather than subdividing.** The
  classic fractal midpoint method spends its detail at scales too small to see
  once a bolt is two pixels wide, and is far harder to keep in a vertex budget.
- **The displacement tapers to zero at both ends** (`sin(t·π)`). Without it the
  endpoints wander off the line they were asked to connect, so a bolt aimed at
  the flash visibly misses it — the detail that stops it reading as lightning.
- **A bolt is a chord *through* the strike point, not a line ending at it,** so
  it enters and leaves frame like something arcing past rather than terminating
  politely on screen. The mask clips the overshoot for free. Scene Warp uses a
  much shorter chord relative to its frame (0.28 of the diagonal against the
  viewscreen's 0.75) — scaled to a scene rect, a bolt reads as a crack across
  the whole map instead of weather somewhere in it.
- **Two stroke passes, wide-soft then thin-bright,** the same construction
  `engine-trail-vfx.js` uses. A single stroke reads as a drawn line; the pair
  reads as something incandescent.
- **Redrawn per *strike*, never per frame.** Between strikes the Graphics are
  hidden, and the flicker moves the container's alpha rather than re-tracing any
  path, so a storm costs a redraw a second or two rather than sixty. On Scene
  Warp that matters more, since its tick is on the critical path for the map.

`strokePolyline` in [starfield-common.js](scripts/starfield-common.js) is the
shim (v7 sets the line style *before* the path, v8 strokes it *after*, the same
inversion `gFillRect` handles). **Round caps and joins are load-bearing, not a
nicety** — a bolt is short segments meeting at sharp angles, and mitred joins
spit visible spikes out of every one. `spawn-picker.js`'s `stroked` is the better
shim but drags lcars-theme and spawn-patterns in with it, far too much for a
per-frame renderer. `strobe.bolt` is optional: an environment wanting only the
flash omits it. The **static** layer is two grain sprites
stacked one above the other so the rolling tear is seamless without a
`TilingSprite`, whose constructor signature changed between PIXI v7 and v8; the
scanline texture is baked at the region's own height so a plain horizontal
stretch is exact, and is separate from the noise frames because scanlines must
not flicker.

This is the module's **only `RegionBehaviorType`** ([scripts/warp-viewscreen-behavior.js](scripts/warp-viewscreen-behavior.js)). Core's `RegionBehaviorConfig` builds the whole sheet from `defineSchema()`, so **there is no `.hbs`** — labels and hints are literal strings in the field options. It deliberately omits `_createEventsField()` (it never reacts to token movement), which suppresses the sheet's "Subscribed events" fieldset. `TypeDataModel.schema` sets `name = "system"`, so schema fields render as `name="system.vanishX"` — that is what lets the injected **Set Vanishing Point** button write into the native inputs and rely on ordinary form submission, the same trick `region-pad-config.js` uses.

**Registering a document subtype takes three things that must agree, and two of them are not JavaScript.** `Document.TYPES` reads `game.model`, which the *server* assembles from package manifests — so `CONFIG.RegionBehavior.dataModels` alone leaves the type absent from the Add Behavior dropdown with no error anywhere:

1. `module.json` must declare `documentTypes.RegionBehavior.warpViewscreen` — and **the manifest is only re-read when the world is launched**, so a browser reload will not pick this up.
2. The server namespaces it, so the type id is **`sta2e-toolkit.warpViewscreen`**, not the bare name. `VIEWSCREEN_TYPE` and the `CONFIG.RegionBehavior.*` keys must all use the namespaced form.
3. `typeLabels` must hold an **i18n key, not a literal string** — `createDialog` does `game.i18n.has(label) ? localize(label) : type`, so a plain string silently falls back to printing the raw type id. The key is `TYPES.RegionBehavior.sta2e-toolkit.warpViewscreen` (what core's own localization pass would derive), with the hint at `TYPES.HINTS.RegionBehavior.…`.

`registerWarpViewscreenBehavior()` checks `TYPES` after registering and warns if the manifest side did not take, rather than leaving a silently missing menu entry.

Three rules the implementation depends on:

- **No socket action anywhere.** The GM writes `phase`/`phaseAt` to the behavior and Foundry replicates the document update itself, the same reasoning as Q Flash Move. It also gives correct state on reload and for a player who joins mid-warp, which a one-shot broadcast cannot.
- **`phaseAt` is a wall-clock stamp, and each client derives its own ramp position from it.** Nobody writes a second update to end a ramp: `entering` settles into `cruise` and `exiting` into `idle` locally, from elapsed time. Anything that labels a button must use `effectivePhase()`, not the raw stored `phase`.
- **Sounds play locally in the `updateRegionBehavior` hook, never broadcast** — every client already receives the update, so broadcasting would double every cue. The warp loop is also (re)started on `behaviorViewed`, because a client arriving mid-warp sees no phase update.

The renderer ([scripts/warp-viewscreen-vfx.js](scripts/warp-viewscreen-vfx.js)) is a pinhole projection: a star holds `(x, y, z)` and projects to `vanishingPoint + (x/z, y/z) * FOCAL`, so the stretch and the forward/rear reversal fall out of the maths rather than being faked. Stars are **sprites sharing one generated gradient texture** (transform-only updates), not a `Graphics` redrawn each frame. The mask is a `PIXI.Graphics` filled from `regionPolygons()` — a core `RegionMesh` is not a reliable PIXI mask. Config is re-read from `behavior.system` every tick, so a slider drag is live for everyone with no re-attach; only pool size, palette, layers and the vanishing point need `refreshViewscreen()`.

What makes it read as warp rather than as moving dots, in rough order of impact:

- **Per-star colour.** A single tint looks like wallpaper. `_buildPalette()` mixes the base and accent hues into `PALETTE_SIZE` colours — mostly cold white-blue, some hot white cores, a `variety`-controlled minority pulled to the accent. A star takes one at seed and on every recycle, so **tint is never written per frame** (the setter converts a colour on each write, which across a thousand stars is not free). The container `GlowFilter` is deliberately weak: it carries one colour, so leaning on it flattens the per-star hues back out.
- **Hairline thickness.** Nearness shows as brightness and length, never as width. `STREAK_MIN_THICK`/`MAX_THICK` are the far/near ends at a Thickness of 100% (~1px, what a trailed star actually looks like); the setting scales the whole range rather than just the near end, so a thin or fat field keeps the same slight sense of depth. Below 100% streaks go sub-pixel and read as fainter rather than thinner, which is why the field floors at 50%.
- **Density.** 600 by default; a couple of hundred reads as sparse.
- **`WARP_STRETCH` and the `maxLen` clamp**, both tuned by measuring the length distribution rather than by eye. At 8, warp 6 puts the 90th percentile near a fifth of the viewscreen width; higher values produce full-width streaks that read as rain.
- **Spread** — how wide an area stars emerge from. Implemented by moving the **near plane** (`Z_NEAR_MIN`..`Z_NEAR_MAX`), not by scaling the seed box: the box is sized so the near plane lands exactly on the cull radius, which makes the birth area `radius * zNear / Z_FAR`. Scaling the box instead would widen the birth area but fling stars past the cull radius long before they reached the near plane, so most of the pool would live its life off-screen. Speeds are scaled by the depth range so traversal time stays constant across the setting — though a wider spread *does* lengthen the average streak, since more of the field sits where apparent motion is fastest. At spread 0 about 60% of stars bunch within 6% of the radius of the vanishing point; the 30% default drops that under 10%.

The enter/exit **starburst** (`flash`) is the one look option that is **opt-in rather than opt-out** — it was removed once for being intrusive and then restored as a toggle, so its schema default is `false` and `_readConfig` tests `s.flash === true` rather than `!== false`. Like the backdrop and nebula it is built once in `_buildLayers` and driven by `visible`/`alpha`; the original lazily `addChild`ed it on first flash, which meant a later star-count increase appended sprites over it. Going dark mid-burst calls `_clearBloom()`, since the tick returns early while hidden and would otherwise leave it frozen half-lit and show it again on the way back.

Four traps worth keeping in mind:

- **`Number(null)` is a finite `0`**, so nullable fields must go through `numOrNull()` — testing `Number.isFinite(Number(v))` silently pins an unset vanishing point to the canvas origin instead of the region centre.
- With `sublightDrift` off the container is **hidden**, not merely stopped, or the viewscreen shows a frozen starfield instead of going dark. Coming back from hidden clears every star's `px`/`py`, or the first lit frame draws a full set of clamped streaks.
- The backdrop and nebula are built once and toggled with `visible` — **never created and destroyed on option changes**, which would re-append them above the stars and need child-index juggling that differs across PIXI majors.
- `variety` scales the accent wash on *non*-accent stars too, so 0 is genuinely the base hue rather than faintly contaminated by it. Brightness still varies at 0 — that is depth, not decoration.

**Look presets.** Every environment ships a tuned `defaults` block and picking
one writes it — a starting point, not a destination, so a GM who had dialled a
slipstream to taste redid the same dozen sliders on every region and every scene.
[viewscreen-presets.js](scripts/viewscreen-presets.js) saves that work: named
presets **filed under an environment**, in one world setting shared by every
region, every scene and a co-GM.

**`resolveEnvironmentLook(id)` is the single answer to "what does this
environment look like"** — the built-in tuning with the GM's *default* preset for
that environment laid over it. Anything that used to call `environmentDefaults`
to seed a look should call this instead; `environmentDefaults` remains the way to
ask for the shipped tuning specifically, which is what the panel's
"Built-in defaults" row does. One preset per environment may be the default, and
that invariant is enforced in `setDefaultViewscreenPreset` **and** re-enforced in
`normalizeViewscreenPresets`, because a hand-edited setting or two clients racing
must not be able to leave two.

Four things it rests on:

- **A preset stores the look and nothing else** (`PRESET_FIELDS`). Not `phase`,
  not `warpFactor`, and deliberately not `vanishX`/`vanishY`/`inbound`/
  `aboveTokens` or the backdrop image — those describe *this region*, and
  carrying them between regions would aim one viewscreen at another's vanishing
  point. `environment` is the key a preset is filed under, not a field it holds.
- **There is no write-through here, unlike the image library.** Moving a slider
  must not quietly rewrite the saved preset, or a GM could never try something
  without losing what they started from — so presets carry an explicit Update
  button where the image block deliberately has none. That asymmetry is the
  point, not an oversight.
- **`lookPreset` on the behavior is only a pointer** into a world-level library,
  which is why `_hideLookPresetField` takes it off the config sheet entirely
  rather than injecting a select over it. Removing the whole form group also
  removes it from the form, so ordinary submission leaves the stored value alone
  instead of blanking it.
- **The panel needs an `updateSetting` hook.** Presets are a setting, not a
  document, so none of the `*RegionBehavior` hooks fire when a co-GM saves one
  and the panel would show a stale list. Preset writes also do not come back
  through `_apply`, so `_runPresetWrite` re-renders itself.

Deliberately **not** shared with Scene Warp: the two surfaces share most look
field names but not all of them, and a half-applying preset is worse than none.

**Backdrop images.** A viewscreen can *show* something — a planet, a starbase, a
star chart, a tactical display — as a sprite drawn inside the region outline and
clipped by the same mask as everything else. The GM keeps a **named library per
region** and flips between entries from the panel mid-scene.

The data model is split in two, and the split is what makes the config sheet work
for free:

- **The live backdrop is seven flat schema fields** (`imageSrc`, `imageFit`,
  `imageScale`, `imageOffsetX/Y`, `imageAlpha`, `imageAbove`). The renderer reads
  those directly and never looks an entry up by id.
- **`images` is an `ArrayField` of saved presets**, and `activeImage` names one.
  Picking an entry **copies** its values into the live fields in one update —
  exactly the shape the Environment select already uses for
  `{ environment, ...environmentDefaults(id) }`.

**Core's auto-sheet is what forces that split, and it does it silently.**
`RegionBehaviorConfig#_getFields` only emits schema fields whose class has
`hasFormSupport`, which is defined as "overrides `_toInput`". `ArrayField` does
not, so the library is skipped with no error and no broken control — while
`FilePathField` *does*, and renders a native `<file-picker>`. So the live row
costs no injection at all, and the only hand-built control is the `<select>` that
replaces `activeImage`'s bare id textbox (`_injectImageLibrarySelect`, a sibling
of the vanishing-point button on the same `renderRegionBehaviorConfig` hook). It
writes the chosen entry into core's own rendered inputs and lets ordinary form
submission persist them — the same native-form-path trick, so the sheet still
never calls `document.update()`.

Five things the implementation rests on:

- **One sprite, two parents.** `imgBelow` sits on the backdrop colour under
  everything that moves; `imgAbove` sits over the wash (so it is not tinted) but
  under the grain and bloom — a screen breaking up should break up *over* the
  picture. Both containers are built in `_buildLayers` and never move;
  `imageAbove` `addChild`s the one sprite into the other, which reparents with no
  texture reload and no child-index maths that differs across PIXI majors.
- **Any layer the dark gate switches off must have an owner that switches it back
  on.** `_setFieldVisible` hides the animated layers individually, and a layer
  nobody claims stays hidden for good — which is exactly what happened to
  `envLayer`: nothing set it `visible`, so turning off "Drift When Idle" once
  emptied the environment pool permanently, invisible on plain warp (which has no
  pool) and total on a tunnel (where the pool *is* the effect). `_syncEnvLayer`
  now owns it, alongside `_syncHaze` / `_syncWash` / `_syncGrain`; the function's
  docblock carries the full ownership table.
- **The dark gate can no longer hide the container.** A GM showing a still planet
  with drift off must see the planet, not a black rectangle — the same argument
  `interference` already wins. `_setFieldVisible` turns the *animated* layers off
  individually instead, and comes back on by re-running the syncs that already own
  their own visibility rather than second-guessing them. `refreshViewscreen` and
  `rebuildMask` must **re-assert it after their sync pass**, or a slider nudged
  while dark quietly relights the haze and the wash.
- **Offsets are fractions of the region's own bounds, not pixels**, so a saved
  backdrop keeps its framing when the region is later moved or reshaped.
- **The texture cache is shared and must survive teardown.** `_loadImageTexture`
  is the `hull-decals.js` three-tier loader with its negative cache (a 404 is
  resolved once). `_destroyInstance` therefore destroys the sprite but **not** its
  texture — *except* for a video, which the instance owns outright because a
  `<video>` carries one playhead and two regions on one file would share it. That
  is the whole reason `imgOwnsTexture` exists.
- **The panel is two columns, and they scroll separately.** The image block is
  the whole right-hand one. Both columns are a fixed `COL_W` and the shell a
  fixed `PANEL_W`, so the panel never resizes under the pointer as controls
  appear and go away; `COL_MAX_H` caps the height so a long column scrolls
  instead of running off the bottom of the screen, which is what the
  single-column panel did once the image block was added. A *shared* scrollbar
  on the body would have dragged the short column out of view with the long one.
  `_showSide` collapses the second column with `style.display` rather than
  `hidden`, since every style here is inline and an inline `display: flex`
  outranks the UA stylesheet's `[hidden]` rule.
- **A backdrop's file is its identity; everything else is its framing, and the
  two must not be treated alike.** `_apply` mirrors live edits back into the
  active library entry so a nudged slider sticks to the saved backdrop — but it
  mirrors `IMAGE_FRAMING_FIELDS`, **not** `IMAGE_ENTRY_FIELDS`. With `src` in
  that mirror, browsing for a second picture rewrote the *first* entry's file
  before the second had even been saved, so every entry ended up pointing at the
  most recently chosen image and the library looked broken. Changing the file
  therefore **detaches** (`activeImage: ""`) on both surfaces rather than writing
  through, and the select drops to "Not from the library" until it is saved under
  its own name.
- **Selecting an entry must settle every live field**, falling back to
  `IMAGE_ENTRY_DEFAULTS` for any key it never stored. Foundry drops `undefined`
  from an update payload, so a missing key silently leaves the *previous*
  backdrop's value in place — the same class of sticky-state bug, one step
  removed. The fallback uses `??`, since an offset of 0 and `above: false` are
  real values.
- **`_syncImage` is fire-and-forget and must never reject.** It is called from the
  three sync paths (`attachViewscreen`, `rebuildMask`, `refreshViewscreen`) and
  awaited by none of them, so the async half is wrapped. After the await it
  re-checks both `inst.finished` and that `imgSrcLoaded` is still the file it
  started loading — the GM can pick a different one mid-flight.

Sounds and ramp timings live in **Settings → Sounds & Animations → Viewscreen** ([effect-config.js](scripts/effect-config.js) `warpViewscreen` tab). Unrelated to `warp-jump-vfx.js`, which is the ship's own jump on the map.

### Scene Warp

The whole tactical map at warp: parallel star streaks running across the scene on
a course the GM sets, every ship holding a bow-forward formation heading, and
weapons firing without slewing to face their targets. Driven from a GM-only
floating panel (`Shift+W`, or the toolkit widget's Scene Warp button).

Distinct from the two things it sits between: the **Warp Viewscreen** above is the
*forward* view clipped to a Region, and `warp-jump-vfx.js` is one ship's jump *to*
warp. This is the sustained state of being there.

[scene-warp.js](scripts/scene-warp.js) owns the state — one scene flag,
`flags.sta2e-toolkit.sceneWarp`. It **imports nothing on purpose**: both
[weapon-configs.js](scripts/weapon-configs.js) and
[native-weapon-vfx.js](scripts/native-weapon-vfx.js) consult it from deep inside
the firing path, so it has to stay a leaf, exactly as
[actor-faction.js](scripts/actor-faction.js) does. It carries the viewscreen's
three rules verbatim and for the same reasons — **no socket action** (the Scene
update replicates itself, which is also what gives a player joining mid-warp the
right picture), **`phaseAt` is a wall-clock stamp** each client ramps from, and
anything labelling a button reads `effectiveScenePhase()` rather than the stored
`phase`. `isShipActor` here is the **widest** of the codebase's several ship
tests; do not add a fourth ([main.js](scripts/main.js)'s copy misses
`spacecraft2e`).

**The renderer** ([scene-warp-vfx.js](scripts/scene-warp-vfx.js)) is two nested
containers, and everything follows from that: an **outer** in canvas space masked
to `canvas.dimensions.sceneRect`, and an **inner** rotated to the course, in whose
local space the stars live. Stars advance along local **+Y only** and wrap by
modulo on that one axis. That buys correct wrapping at any angle (advancing along
a canvas-space vector instead means wrapping a diagonal band through an
axis-aligned rect, which gaps along two edges), no per-star `atan2` — every streak
points the same way locally, so `sprite.rotation` is a constant — and a course
change as one tween of `inner.rotation`, whose sweep of the star pattern around
the scene centre is what reads as banking onto a new heading. The rotation is
simply **the compass course in radians**: a container rotated by θ maps local
(0,1) to (−sin θ, cos θ), and setting that equal to `starFlowVector(course)`
reduces to θ = course.

Four things the look rests on:

- **Depth bands, not one field.** Far/mid/near differ in speed, length, alpha and
  thickness; a sparse fast **fourth band draws over the tokens**, which is the
  parallax. It lives in a *separate outer container* at a positive zIndex — it
  cannot sit inside the same z-sorted parent as the others.
- **Tint and alpha are written at seed and on recycle, never per frame.** Both are
  constant for a star's life, and the tint setter converts a colour on every
  write. Length and thickness are band-constant, so they resolve to one scale pair
  per band rather than going through the `width`/`height` setters per sprite.
- **`WARP_STRETCH` is 6.5, lower than the viewscreen's 8** — a top-down field is
  seen broadside, where the same multiplier gives visibly longer lines than
  head-on. Measured rather than eyeballed: at warp 6 the near band is ~11% of the
  field span and the `MAX_LEN_FRAC` clamp only binds on the foreground band at
  warp 8+, so streaks are not uniformly max-length (which reads as rain).
- **No backdrop fill.** Unlike the viewscreen this overlays your map art, so there
  is no `_syncBackdrop` equivalent, and `drift` is opt-**in** rather than opt-out —
  a scene merely *configured* for warp must not lay drifting stars over a normal
  encounter.

**The heading lock is absolute**: ships translate bow-forward and never turn. The
movement runners in
[ship-card-movement.js](scripts/combat/ship-card-movement.js) still fly their arcs
and glides but drop the facing, via `_moveUpdate` — stripping the key rather than
skipping the update keeps every path moving as it did. The standalone rotate loops
are guarded at their own call sites instead. A `preUpdateToken` hook in
[main.js](scripts/main.js) reverts player rotations and lets GM ones through as a
**per-token** override; it deliberately does *not* re-aim the fleet, which would
let one nudge cascade across the map. `alignFleetToCourse` marks its own writes
with `sta2eSceneWarpAlign` so that guard can tell them apart.

**The Warp movement task on a scene already at warp is a station change, not a
jump** — `_runWarpStationChange` glides the ship and skips the turn, run-up,
flash, vanish and hull smear. It also must **not** touch the nacelle glow: Scene
Warp holds that lit, and firing the jump's own `broadcastWarpChargeGlow`/`stop`
would pop the nacelles dark mid-warp.

**The scene-wide "No Weapon Turn" switch** is read by `isWeaponAutoRotateDisabled`
in [weapon-configs.js](scripts/weapon-configs.js) — the single choke point that
already gates both the facing prep and the emitter pick, so firing-arc enforcement
drops with it (intended: at warp everyone is abeam of everyone). Its twin
`_isWeaponAutoRotateDisabled` in
[native-weapon-vfx.js](scripts/native-weapon-vfx.js) **must be kept in step**, or
the beam leaves from a different emitter than the rules picked.

**The nacelle glow is local on every client, not broadcast.** Each client runs
`playWarpChargeGlow` for itself off the same flag, which is why the hold can be
long: the anti-stuck `peakHoldMs` cap exists for a *broadcast* glow whose stop a
client might miss, and here the same client that starts one owns stopping it. A 5s
heartbeat reconciles (so a ship dropped in mid-warp lights up on its own) and
re-arms only a genuinely expired glow — a re-arm visibly restarts the brightness
ramp, so the interval is set well short of the hold to make that effectively never
fire. `sweepMs` is 1, not 500: the fore-to-aft sweep is the *jump's* power-up beat,
and a ship already at warp has its nacelles lit.

Ramp timings live in [settings.js](scripts/settings.js) (`sceneWarpEnterMs` /
`ExitMs` / `StarSpeed`). It has no sounds of its own.

**Environments map onto the bands rather than replacing them.** An environment
with a particle spec contributes a *second set of bands* beside the star ones —
same depth definitions, same containers, same thinning — each of one of two
kinds. A `streak` band is stars and anything with `stretchMul > 0`: length and
thickness are band-constant, so they still resolve to one scale pair and the
deadband still elides almost every write. A `tumble` band is anything with
`tumbleDeg`: without a z axis a particle's depth *is* its band, so its scale is
fixed for its life and written at seed, leaving only position and rotation per
frame. `_poolSignature` gained `environment`, `intensity` and `starMix`; dice
thinning needed no change at all, because an environment band is an ordinary
band. The wash here is **additive and low-alpha**, unlike the viewscreen's, since
it lies directly on the GM's map art rather than over a backdrop this renderer
deliberately does not paint — and the wash and flash sprite are built **only for
an environment that uses them**, which is what keeps plain warp's sprite tree
byte-identical to the field that predates environments.

**Performance — five rules the tick depends on.** The field runs every frame, so
everything in `_tick` is on the critical path, and it shares a frame budget with
whatever else is drawing (Dice So Nice was what exposed all of this).

- **Read the config and the timing exactly once per frame, and pass them down.**
  `_rampFactor(cfg, timing)` and `scenePhaseFrom(cfg, timing)` take values rather
  than fetching their own — the `scene`-taking `effectiveScenePhase()` is for UI
  code only. Before that split, `_tick` → `_rampFactor` → `effectiveScenePhase`
  each re-derived both, giving **3 `getFlag` and 9 `game.settings.get` per frame**
  (540 a second), all of it *above* the early-return that skips a dark field.
  Both reads are memoised too — `getSceneWarp` on the raw flag by **object
  identity**, since `getFlag` returns the same reference until the document is
  updated — but the signature discipline is what stops it coming back.
- **A dark field unhooks its ticker** (`_sleep`), rather than returning early
  every frame. `syncSceneWarp()` re-arms it and runs on every `updateScene`, and
  the phase only ever leaves idle through a flag write, so nothing can strand it
  asleep. The exit ramp still finishes first: `_sleep` only fires once `ramp`
  actually reaches 0.
- **Streak length is driven by a smoothed `dt`; position by the real one.**
  Smoothing position would let the field drift out of step with wall-clock time,
  but length is a look — driven from raw frame time it makes every streak in the
  field pulse in sympathy with frame-rate jitter, which is exactly what a 3D dice
  roll produces.
- **The scale deadband must stay relative** (`SCALE_DEADBAND`). `sx` is a texture
  multiple — around 6 for a near-band streak at warp 6, near 0.02 for a drifting
  one — so an absolute epsilon tight enough to matter at the bottom of that range
  never triggers at the top, and every one of ~750 per-frame scale writes comes
  straight back the moment frame time jitters. Measured: 749/frame → ~7/frame
  under realistic load jitter.
- **Dice thinning moves each band's `active` count; it never rebuilds the pool.**
  A rebuild would reseed every star mid-flight and visibly jump the whole field,
  twice per roll. `_diceRolling` is a **count, not a flag** — a task roll and a
  damage roll are routinely in the air together, and a boolean would restore the
  field while dice were still on screen. A watchdog clears it if a
  `diceSoNiceRollComplete` never arrives.

**Quality (`sceneWarpQuality`) is `scope: "client"`, and must stay that way.**
Frame rate is a per-machine problem: a player on a laptop needs to turn the field
down without the GM deciding it for the table, which a scene flag would do. It
only ever *reduces* what the scene's own Star Count and band toggles ask for, and
depth-band shares are renormalised over the surviving bands so Star Count keeps
meaning the same number of stars at every quality. The GM panel's Quality row is
a convenience mirror of that client setting, not scene state.

`starfield-common.js` carries a `cachedSetting` memo (cleared on `updateSetting`)
that the **viewscreen** uses for the same reason — its `getViewscreenTiming()` is
also called from inside its own `_tick`. `scene-warp.js` deliberately duplicates a
dozen lines of that rather than importing it, because staying import-free is what
lets the firing path consult it without a cycle.

### Warp Token Stretch

The ship's own hull elongating along its heading at both ends of a jump
([warp-stretch-vfx.js](scripts/warp-stretch-vfx.js)) — as opposed to
[warp-jump-vfx.js](scripts/warp-jump-vfx.js), whose flash, corridor and nacelle
glow are all drawn *around* the ship and never touch it. This is the **only place
in the module that deforms a token's sprite**.

The stretch is **anchored, not symmetric**: departing, the trailing end holds
while the bow tears forward into the flash; arriving, the leading end pins to the
destination and the hull compacts onto it from behind. A symmetric smear was
tried first and reads wrong — as much hull grows backwards as forwards, which
cancels the run-up lunge the movement runners perform and makes the ship look
like it never moved. Anything revisiting the look should keep the anchoring.

Three things it rests on, all easy to break:

- **The stretch axis is the mesh's local Y, not a canvas direction.** PIXI scale
  is applied before rotation, and every runner turns the ship to face its
  destination before the flash (the rotate loops in `ship-card-movement.js`, and
  `bearingToTokenRotation(heading)` in `ship-spawner.js`), so the hull's long axis
  lies along the line of travel. A plain `mesh.scale.y` multiplier therefore
  smears along that line with no matrix work — but nothing corrects for a token
  that is not facing where it is going.
- **The anchor offset is in canvas space, taken from the caller's direction of
  travel — never derived from the mesh's own rotation.** Foundry treats
  `document.rotation === 0` as facing *south* (`Token#_refreshRotation` writes
  `mesh.angle = document.rotation` unmodified, and core's own auto-rotate uses
  `bearing - 90`, exactly as this module does), so which end of a given token's
  *artwork* is the bow is not knowable from inside the effect. The caller knows
  where the ship is going, and that is the only end-identification needed:
  `anchor: "stern"` pins the trailing end of the **motion**, `"bow"` the leading
  end, and no `dir` degrades to symmetric. The sprite is centre-anchored (0.5/0.5
  from `document.texture.anchorX/anchorY`), so pinning an end is a shift of half
  the *added* length along that direction.
- **Core rewrites both `mesh.scale` and `mesh.position` from scratch,** so
  neither can be written once. In v14 every scale write funnels through
  `Token#_refreshMeshSizeAndScale` (called by both `#_refreshSize` and
  `#_refreshMesh`) and every position write through `#_refreshPosition` — and
  `refreshSize` propagates `refreshPosition`, so a size refresh moves the mesh
  too, while `_onAnimationUpdate` raises both every frame of a glide.
  `registerWarpStretch()` chains those two, re-captures the base core just wrote,
  and re-applies — recomputing from scratch the way `_applyMarkerLayout` does in
  [initiative-turn-marker.js](scripts/combat/initiative-turn-marker.js). The
  capture is **guarded against reading back our own output**, each half
  independently: a patch firing when core did *not* rewrite that value would
  otherwise fold the multiplier into the base and compound it every frame.
  `_applyStretch` records exactly what it wrote — in two separate try blocks, so
  a failed position write can never leave the scale's record missing — and
  `_captureBase` skips whichever half still matches.

**The warp flash fires at the far tip of the smear, not at the token.**
`getWarpStretchTipOffset()` returns the canvas offset from the token centre to
the end *opposite* the anchor at full stretch (`C + s·d·L·(m - 0.5)`, derived in
its docblock), and the runners add it to the flash coordinates — so a departing
ship punches into the burst with its bow and an arriving one streams forward out
of one behind its stern. It must be read **while the owning stretch is running**,
since it needs the registry's captured *base* hull length and the live mesh is
mid-smear by then; with no stretch it falls back to measuring the resting mesh,
and it returns a zero vector for every degenerate case so callers add it
unconditionally. Note the offset is large — a 2-square ship at 7× puts the tip 13
squares out — which is why both corridors check that the two tips have not
crossed before using them and otherwise fall back to the token centres. In
[ship-card-movement.js](scripts/combat/ship-card-movement.js) `runWarpFleeCard`,
`stretchCfg` is resolved *above* `openEffect` rather than beside the stretch:
a `flyThrough` style calls that closure before the stretch exists, and the
closure would otherwise hit the temporal dead zone on it.

Unlike position, rotation and alpha, a sprite deformation is **not a document
field**, so Foundry replicates nothing — `broadcastWarpStretch` exists for the
same reason `broadcastEngineTrail` does (`warpStretchVfx` / `stopWarpStretchVfx`,
scene-guarded and ungated in `main.js`). A non-1 target is **held** after the
ease finishes, with the ticker released, which is what lets the depart beat leave
the hull smeared while the ship is invisible; only a target of 1 self-restores.
Amount comes from the style's `stretch: {max, squeeze}` field scaled by the
`warpTokenStretch` percent (Settings → Sounds & Animations → Ship Tasks) — the
percent scales the *elongation*, so 0% is genuinely no stretch. Both rifts and
`qFlash` set `stretch: null`: a ship flying through a portal is not accelerating.
`runWarpEngageCard` reads the `standard` style's stretch rather than the ship's,
which does not weaken its style-agnostic contract — a look is not a timing.

### Deflector Dish

The navigational deflector, fired from the Token HUD's **Deflector Dish** section
([deflector-hud.js](scripts/deflector-hud.js)) and drawn by
[deflector-vfx.js](scripts/deflector-vfx.js). Four looks out of one placed
emitter:

| type | shape | aims at |
|---|---|---|
| `chargeGlow` | tiny motes drawn in from open space ahead of the ship, straight down a cone into the dish | nothing |
| `pulse` | a crescent shockwave — smooth bright front, turbulent fog tail — that **swells and slows** as it crosses | a target |
| `beam` | **several** lances fanned across the target area | a target |
| `stream` | a translucent column with glowing motes running down inside it — **latched**, so it holds until stopped | a target |

**Purely cosmetic** — no roll, no Power cost, no chat card, no rules hook. The
engine trail is the contract it matches, and most of its scaffolding is that
file's, lifted deliberately. Only the charge cone is aimless; the other three
take a target point (a targeted token, else a canvas click) from whichever
surface fired them, which is also why the emitter's **facing aims the charge
cone and nothing else**.

**The effect type is ship state, not emitter state.** A dish is one physical
location and all four effects come out of it, so a `type` field on the emitter
would mean stamping four markers on the same pixel and a marker list of
overlapping dots. `anchors.deflectorEmitters` is pure placement
(`{x, y, label, facingDeg, layer}`, facing defaulting to **0 — fore**, unlike an
exhaust's 180) and `settings.deflector` is
`{enabled, type, chargeGlow, pulse, beam, stream}` — structurally `engineTrail`
with four modes instead of two, which is what makes every normalizer a near-copy.
Six dials are shared (`colorMode`, `customColor`, `alpha`, `blendMode`, `width`,
`durationMs`); the rest are per-type and are emitted **only for the types whose
defaults declare them**, the same way the engine block treats `glowSize`.

Six things the implementation rests on:

- **`_deflectorRows` is why four effect types did not cost four template blocks.**
  `_chargeRows` had already established a generic dial descriptor
  (`{key, label, type, min, max, step, value, isColor, pickerValue}`) rendered by
  one `{{#each}}` and read back by one `[data-…-setting]` sweep. The deflector tab
  is that pattern again, so adding a fifth effect is a table entry.
- **The dials are read back onto the type the FORM was built for**, stamped as
  `data-deflector-form-type` on the settings block — not onto whatever the type
  select currently says. A `change` on that select fires *before* the re-render,
  so reading it live would copy one effect's dials onto another's block. Same
  hazard, and same fix, as `_emitterFormIndex`.
- **A preview is always a burst, even for the two sustained types.** Auto-preview
  fires on every slider change, and a charge glow that held would sit lit on the
  canvas until the GM went hunting for the Stop row. `previewDeflectorEffect`
  releases it after `PREVIEW_HOLD_MS`, the same beat the warp-glow preview uses.
  It also takes settings and emitters **as arguments**, like `previewEngineTrail`,
  so unlike the warp glow the editor never has to persist the flag to see what it
  is dragging.
- **`createBeamRibbon` exposes `setSegment`, so the lance tracks a moving hull.**
  Both the shader path and the mandatory Graphics fallback (the ribbon returns
  **null** whenever `beamShaderAvailable()` is false) are re-placed every frame
  from a re-read emitter point, so the two cannot drift apart in behaviour. One
  container alpha drives the envelope for both, because the beam shader's
  `_preRender` copies `mesh.worldAlpha` into `uAlpha`.
- **A charge mote rides a straight ray, held as `(along, lateral)` rather than as
  an angle.** Its offset from the axis is `u * along * tan(coneHalf)`, so both
  terms fall to zero together and the path is a line onto the dish that cannot
  leave the cone. Holding a fixed *angle* and shrinking the radius instead — the
  obvious formulation — seeds every mote on a circular arc and sweeps each
  through a curve: the field reads as **motes orbiting the ship** rather than
  being drawn in from the space ahead of it. There is deliberately **no swirl
  dial**; it was tried twice and it is the wrong read for an intake. The intake
  also reaches well out in front (`radiusPx` 420 against a 44° cone) — a short
  wide cone reads as a glow on the nose rather than as something being pulled in
  from open space.
- **A removed dial is removed from the DEFAULTS, not defaulted to zero.**
  `_normalizeDeflectorModeSettings` only emits a dial the type's own defaults
  declare, so deleting `swirlTurns` there also drops whatever a ship saved while
  it existed. Setting the default to 0 instead would have left every
  already-saved ship swirling, since a saved flag carries its own value.
- **The crescent is TWO layers, and the split is the whole look.** A *front* —
  seven nested lens fills sharing one outer arc, five shrinking inward plus two
  wider faint ones *outside* it, so additive stacking peaks at the leading edge
  and blooms just past it — and a *tail* of turbulent blobs shed **behind** that
  front, whiter, wider in sweep, dispersing and thinning backwards, and lagging
  further the faster the wave is still travelling (so it stretches on the way out
  and gathers as it slows in). An earlier version laid the haze *on* the arc,
  which fuzzed the leading edge and left the wave with no front at all: what
  makes it read as a shockwave rather than a cloud is that **one edge is clean**,
  so nothing noisy may touch it. `_drawCrescent` draws no bright spine for the
  same reason. The tail container is added **before** the front's Graphics, so
  the fog can never draw over the edge. The taper is still what makes it a
  crescent — the lens thickness and the fog density both fall to nothing at the
  tips on the same `(1 - u²)` profile — and the deceleration and the swelling are
  **the same eased parameter**, so they cannot drift apart.
- **`ringCount` defaults to 1.** One well-formed shockwave is the look; three
  staggered crescents read as ripples, which is a different effect.
- **The lance bundle fans about the DISH, not about its own centre.** Rotating
  each endpoint around the emitter is what makes the beams converge where they
  leave the ship and spread where they land — which is what "across the target
  area" means. Each lance gets its **own sub-container**, so a per-beam flicker
  is one alpha write and works for the shader too (`_preRender` copies
  `mesh.worldAlpha` into `uAlpha`).
- **A stream mote's lifetime is derived, never configured.** It holds a fixed
  lateral place in the column and advances at `speedPxPerSec`, so the life falls
  out of the distance — which is also what keeps the motes correct when the ship
  drifts and the column lengthens mid-flight.
- **Tint is written at seed and on recycle; alpha deliberately is not.** The fade
  along a mote's path *is* the effect, and these pools are two orders of magnitude
  smaller than a star field — the rule that matters is the colour conversion in
  the tint setter, which is what the Scene Warp note is about.
- **The stream is the one effect that can be LATCHED, and the latch has no
  timer.** `opts.hold` makes `_runStream`'s `emitting` predicate ignore
  `durationMs` and passes `totalMs: Infinity`, which `_makeRunner` reads as
  "arm no backstop" — the `Number.isFinite` guard there is load-bearing, since
  `setTimeout(fn, Infinity)` fires on the **next tick** rather than never. Three
  things follow. Its `stop()` must take the release level from the *sustained*
  brightness, or a column held for seconds computes a negative alpha off
  `durationMs` and snaps off instead of fading. `hold` has to travel **in the
  socket payload** — it is an instruction about the firing, not a look, and
  without it every remote client runs the burst and goes dark at `durationMs`
  while the firing client's column is still up. And it ends only on `stop()`,
  on `canvasTearDown`, or on `token.destroyed` — the per-tick check that exists
  because this is the first deflector effect that can outlive its ship — which
  is also why the stop handler's deliberately missing scene guard matters more
  here than anywhere else. The Token HUD's Stream row is a **toggle** built off
  the type-filtered `hasLiveDeflectorEffect(id, "stream")`, so a held charge
  glow cannot relabel it; the burst stays reachable from the editor's Preview
  and from `playDeflectorEffect`, which is what keeps the `durationMs` dial
  meaning what it says.

Sounds are four keys in **Settings → Sounds & Animations → Deflector**, played
**locally on every client** (`AudioHelper.play(…, false)`) because every client
runs `playDeflectorEffect` for itself off the broadcast — `true` there would
multiply one shot by the number of connected clients. The tab carries **no timing
rows**: every duration is a per-ship dial in the editor, where it is tuned against
a live Preview, and a second copy would be a stale second source of truth.

Socket actions are `deflectorVfx` / `stopDeflectorVfx`, play-locally-then-raw-emit
(never `emitToolkitSocket`), `sceneId` from the **source token's** scene, the
target as **coordinates rather than a token id**, and the stop handler
deliberately **un**-scene-guarded — a stop discarded on a guard strands a
sustained effect lit for good.

Covered by [tests/deflector-vfx.mjs](tests/deflector-vfx.mjs), which drives all
four renderers against a stubbed PIXI and asserts the teardown, the registry, the
hold-vs-burst split and the broadcast payload.

### NPC Roller

[scripts/npc-roller.js](scripts/npc-roller.js) — LCARS-styled dice roller dialog (`DialogV2`). Handles two pools (Crew and Ship), clickable die pips for rerolls, Targeting Solution bonus die, and Threat spending for rerolls after the first. Posts results as LCARS chat cards.

### Chat Card Frame

Under the Bracket Console themes (`BRACKET_THEME_KEYS` in lcars-theme.js: `lcars-tng` and
`lcars-fc`), every chat card the module posts other than the task card shares one frame — the
**Bracket Console**: open brackets at the four corners, the title centred in the top
bar's gap, segmented side arms — built by `lcarsChatCard` in
[chat-card-frame.js](scripts/chat-card-frame.js) (`tngChatCard`). It is the task card's
own frame: the same `bracketTop` / `bracketBottom` markup from
[task-card-tng.js](scripts/task-card-tng.js) and the same `.tbc` rules in
[styles/task-card-tng.css](styles/task-card-tng.css), so the two cannot drift. The
accent becomes `--tbc-c` (brackets and title); the side arms and bottom rule stay tan.
The module imports only `lcars-theme.js` and `task-card-tng.js` (itself importing only
`lcars-theme.js`), so any builder can use it without a cycle. The design source is
`docs/tng-card-mockups.html` (Concept B).

Two things the bracket frame rests on:

- **A corner bracket is a border elbow, not a fillet.** `.tbc-brk` has a thick left and a
  thinner top border with one outer radius; CSS draws the inner radius as the outer one
  less the border widths, which is the concave corner. `box-sizing: border-box` on it is
  load-bearing.
- **The side arms are the root's `::before` / `::after`**, positioned between the
  brackets, so neither builder emits markup for them. On a card shorter than two brackets
  they collapse to nothing, which is correct. The body pads itself clear of them.

**The TNG cards are set in Antonio**, bundled in `fonts/tng/` (Latin subset, SIL OFL,
licence text beside it) and declared in task-card-tng.css as `STA2e Antonio`, falling
back to Arial Narrow. Three things make it reach the text:

- **Neither root may carry an inline `font-family`.** The task card's renderer emits none,
  and `tngChatCard` runs the body through **`tngBodyHtml`**, which strips every inline
  declaration naming the Arial Narrow stack (bodies write `font-family:${LC.font}` almost
  everywhere) and keeps any other font a body chose. `injectSpendPanels` runs the same
  pass on the Momentum spend panel, which arrives after render.
- **`.tbc button, input, select` inherit the font**, since Foundry gives controls their own.
- **The chat body's children are zoomed 1.15.** Bodies set their sizes inline for Arial
  Narrow, which Antonio's narrower letters read small at, and no rule can outrank an inline
  size. The zoomed children lay out in the narrower zoomed width, so they still fit.

The reroll tray keeps Arial Narrow: `_armCardSelection` writes its font inline.

**`lcarsCard` in [combat-hud-core.js](scripts/combat/combat-hud-core.js) is the leverage
point**: one private helper builds ~139 of the module's ~175 cards — every damage, injury,
shield, warp, tractor, cloak, destruction and scan card — and its signature already
separated title, accent and body, so the whole family was reskinned without touching a call
site. Roughly nineteen other builders own their own root and were converted one at a time.

Three rules the frame depends on:

- **`legacy` is a thunk, and it is what keeps the other eras frozen.** The frame is
  TNG-only; every other era must render exactly as it did before a card was converted, and
  there are ~19 different "befores". Rather than model them all, each builder hands its
  existing template in as `legacy: () => \`…\`` and gains one frame path beside it.
  A conversion is: lift the body into a local, wrap the old return value, call the helper.
- **The frame wraps; it never rebuilds the body.** A lot of behaviour is anchored inside
  it — the five `renderChatMessageHTML` hooks query classes in card bodies, and
  [momentum-spend.js](scripts/momentum-spend.js) injects its spend panel with
  `insertAdjacentHTML("beforebegin")` against a controls element in there, which is why
  that panel still lands inside the frame rather than after the bottom bar.
- **The helper strips inline `border-radius` from the body's buttons** (`unroundButtons`).
  Card bodies write button geometry inline, mostly `border-radius:2px`, and inline beats
  any rule — so the frame could not round them from CSS at any specificity. Only the
  opening `<button>` tag and only that one property are touched.
- **`rootClass` / `attrs` carry the builder's own root identity forward.** The frame
  replaces the root element, so anything selecting a card *by* its root breaks silently:
  `wireTrackerCard` does `html.querySelector(".sta2e-momentum-tracker")` and returns
  early when it misses, which would kill the tracker's End and Create Trait buttons with no
  error. Pass the class (and any `data-*` the wiring reads) whenever a card has one.

Colour is not the frame's business: `--ccf-c` takes whatever accent the builder already
codes with — hit orange, miss dim, injury red, hazard yellow — so a card keeps its meaning
and only changes shape.

**Under `tos-panel` the same call returns the TOS Console Viewer frame** (`tosChatCard`):
a gunmetal housing, a header whose first lamp and left edge take `--ccf-c`, and the body
in a curved amber CRT. The body goes inside a `.ccf-body` (wirers use it as their host)
through **`tosifyBodyHtml`**, the TOS body pass, because every body — the damage cards
above all — draws LCARS shapes with inline styles that no rule can beat:

- **It classifies each tag by its inline style, then strips only what made it LCARS.**
  A bordered box with `padding:3px` is a stat *tile* (black readout), any other bordered
  div a *plate* (inset panel, keeping a left accent edge as `--tn-c`), a left border alone
  a *note* strip, a bordered inline-block span a *chip*, and inputs / selects *controls*.
  Their background, border, radius and shadow go; `font-family`, `accent-color`, every
  `border-radius` except `50%`, and faint `rgba(…, 0.x)` washes go everywhere. Text
  colour, layout, classes, `data-*` and wiring-toggled `display:none` stay, so a red
  banner stays red and every wirer still finds its elements. chat-card.css redraws the
  `ccf-tos-*` classes; checkboxes and radios become lamps.
- **Decorative emoji are stripped** (`stripDecorativeEmoji`, also on the title): the
  astral emoji and U+2600–26FF (💥 ⚠ ⚔). Arrows, shapes and dingbats (▶ ✓ ✗ ★ →) are
  functional and stay.
- **The Momentum spend panel is injected after render**, past the frame, so
  `injectSpendPanels` runs the same pass on it when its card is a TOS one.
- Buttons still go through `keyifyButtons`, which strips their inline background /
  border / colour / font and stamps `--tck-a` and `--tck-ink` for the gradient. The
  accent is the button's text colour, else its border, else — for a filled LCARS key,
  whose text is near-black — its fill; a near-black or translucent one falls back to the
  theme's primary. Code that repaints a button or a part at runtime still wins, since it
  writes inline afterwards. Covered by [tests/tos-cards.mjs](tests/tos-cards.mjs).

**Under `tmp-console` it returns the TMP Console Monitor frame** (`tmpChatCard`): a grey
duty panel, a header plate in `--ccf-c`, and the whole body on a black monitor whose
border takes the same accent. The body must sit on the monitor, never on the grey: every
body colours its text inline with the `tmp-console` tokens, which are made for black. Its
buttons go through the same `keyifyButtons` and become backlit lenses; the lens rules in
chat-card.css select on `[style*="--tck-a"]`, so buttons injected after render (the spend
panel's steppers) keep their own look.

**Under `ent-panel` it returns the ENT Bridge Touchscreen frame** (`entChatCard`): the
task card's own frame, built from the same `entHead` / `entFoot` markup and `.tec`
rules in [styles/task-card-ent.css](styles/task-card-ent.css). The body goes through
**`entBodyHtml`**, which is the TOS body pass with a different class prefix
(`_consoleBodyHtml(html, "ent")`): the same classifier strips the LCARS boxes and stamps
`ccf-ent-tile` / `-plate` / `-note` / `-chip` / `-ctl`, which task-card-ent.css redraws
as bracketed wells, glass plates and edge strips, and the buttons become tab keys painted
from `--tck-a`. The spend panel gets the same pass.

**Under `klingon` it returns the Klingon Targeting Scope frame** (`klingonChatCard`): the
task card's red housing and `klingonHead`, with the **whole body on the scope** (the
scope element is `.ccf-body`), through **`klingonBodyHtml`** — the same pass again with
the `kli` prefix, its parts redrawn in [styles/task-card-klingon.css](styles/task-card-klingon.css)
and its buttons backlit plates from `--tck-a`. The accent is the scope's phosphor
(`--tkc-c`: border, corner marks, lamp); the housing never changes. Body text keeps its
inline `klingon` token colours, made for near-black. A banner's triangle lead is an
**inline** `::before`, because the banner keeps its own inline padding and a positioned
lead sat on its text. The spend panel gets the same pass.

**Under `romulan` it returns the Raptor Wing frame** (`romulanChatCard`): the task card's
`.trw` frame and `romulanHead` — the title between two swept wings, an empty diamond line
under it — with the body straight on the gridded black (the body element is `.ccf-body`),
through **`romulanBodyHtml`**, the same pass with the `rom` prefix. Its parts are redrawn
in [styles/task-card-romulan.css](styles/task-card-romulan.css): tiles become chamfered
cells with an accent bottom edge, plates ruled panels, banners diamond-led strips, and the
buttons dark hex keys whose two ends take `--tck-a`. The accent is `--trw-c` (wings,
title rule, diamonds). The spend panel gets the same pass. Every other era still gets
`legacy()`.

**The warp travel card** (`postWarpCard` in [toolkit-api.js](scripts/toolkit-api.js))
goes through the frame too: `_warpCardBody` writes it in theme tokens and the shapes the
body passes recognise (two readout tiles, a travel-time note, a stardate plate), and under
the TNG frame its Confirm / Cancel are the task card's keypad. Its old per-era designs are
the `legacy` thunk. The local fallback cards in [warp-calc.js](scripts/warp-calc.js) only
run when the API is missing and keep their bespoke skins, as do the star-system reports.
A keypad in any TNG chat card (`.tbc-pad`, or a direct child holding one) skips the
body's 1.15 zoom, so its keys match the task card's size.

### Working Task Card

The interactive "Working Results" chat card, built by `buildPlayerRollCardHtml`
([npc-roller.js](scripts/npc-roller.js)). Two skins, chosen by the world setting
`taskCardStyle`: **classic** (the inline template at the end of that function) and
**slim** ([task-card-slim.js](scripts/task-card-slim.js) +
[styles/task-card-slim.css](styles/task-card-slim.css)). A card stores its rendered HTML,
so an existing one keeps the skin it was posted with until a reroll/assist/edit/confirm
rebuilds it.

**Colours are inline; only shape lives in CSS.** Both skins hang `data-theme="<lcars theme
id>"` and `getLcCssVars("tc")` on their root, so a per-era *look* is a rule block in
[styles/task-card.css](styles/task-card.css) — never a change to the renderer. That file
carries the base radius vars (`--tcx-radius`, `--tcx-head-radius`, `--tcx-btn-radius`,
`--tcx-tray-radius`) plus one stub block per theme id. **Nothing the renderer emits may
carry an inline `border-radius`** — not the root, not a button — since inline beats the
stylesheet and would put that element out of reach of a per-era rule. Every card button
is covered by the one `.sta2e-task-card button, .sta2e-task-card .sta2e-task-btn` rule;
`.sta2e-task-btn` is on the two `<div>`s drawn as buttons ("Applied to …", "Completed").
The reroll tray is injected inline by `_armCardSelection()` and reads those same vars
with literal fallbacks, which must be kept equal to the defaults here.

**The TNG Bracket Console skin.** Under `lcars-tng` and `lcars-fc` (`isBracketTheme`) the card is rendered by
[task-card-tng.js](scripts/task-card-tng.js) (shape in
[styles/task-card-tng.css](styles/task-card-tng.css)), whatever `taskCardStyle` says and
from the same `skinView` as TOS and TMP, with the same DOM contract. Dice sit in
stadium-outlined strips, every readout is a segmented gauge (6–10 segments, the number
always shown), and the keys are a two-column keypad rounded on their outer ends only. The
frame colour gives the state: orange working, blue assist, green passed, rose failed (First
Contact: periwinkle, tan, green, red).

- **Colour is by role, per theme.** `PALETTES` in task-card-tng.js names every inline colour
  by what it is for (frame state, each gauge, each key); the colours CSS owns (side arms,
  outlines, text, empty segments, note leads) are `--tbc-*` variables with TNG defaults on
  `.tbc` and one `.tbc[data-theme="lcars-fc"]` override block. A new bracket theme is a
  `PALETTES` entry, a CSS block and a `BRACKET_THEME_KEYS` entry.

- **Keys are filled LCARS keys with their colour inline** (`keyStyle`), and every arming
  key carries `data-filled="1"`, so arming lights it yellow.
- **The keypad's rounding is positional.** Odd children are the left column (rounded
  left), even the right. A wide key (`.tbc-key--wide`) spans the pad, and so does a
  left-column key left alone — the last child, or one followed by a wide key (`:has`).
  Wide keys therefore only ever go at the end of a section.
- **Reroll names wrap** inside a key rather than ellipsing (the shared
  `.sta2e-rr-name` rule clips to one line), since keys are two to a row.

Covered by [tests/tng-cards.mjs](tests/tng-cards.mjs), which also has `--preview`.

**The classic TNG spine frame (no longer reached).** Before the Bracket Console, the
classic renderer drew a TNG frame of its own. That code is still there, but since
`lcars-tng` now takes the skin branch first, nothing reaches it. When the active theme
is `lcars-tng` the renderer adds
`sta2e-task-card--frame` to the root (`lcarsFrame` in `buildPlayerRollCardHtml`) and emits
two inert rails; that class, not a `data-theme` selector, is what every frame rule in
[styles/task-card.css](styles/task-card.css) hangs off. **Opting another era in is that one
line in the renderer** — keeping the switch in JS is what keeps every other era out of
reach of those rules. In frame mode the card also swaps its header for an identity row
(`contextLeftLabel` / `contextRightLabel`, which already read "name" and "Comp Range 20"),
drops its border entirely, and `btnFill` turns every button into a filled LCARS key.

**The frame is two gold pieces and nothing else**: a spine down the left with flat ends,
and one `.tcf-bar` heading the results block, which carries the task label and turns
pass/fail coloured on resolve. No border, no bar across the top, no rail down the right;
earlier versions had all three and they were wrong.

Three things the frame's geometry rests on:

- **The concave joins are radial-gradients**, one `::before` and one `::after` on each bar.
  A circle centred on the far corner of a `--tcf-fillet` square, transparent inside its own
  radius, leaves exactly the quarter that hugs the junction. Nothing else in CSS paints a
  concave corner. Without them a bar butts into the spine at a right angle and the two read
  as unrelated rectangles.
- **The bar's colour arrives inline twice**, as `background` and as `--tcf-bar-c`, because
  a gradient cannot pick a colour up from `background` — the fillets need the var.
- **`--tcx-radius` is 0 in frame mode.** The spine's ends have to read flat, and the root's
  corner radius plus its inline `overflow:hidden` would clip them round.

**Three rules the card's styling depends on**, the first two already stated at the top of
both stylesheets:

- **No `!important` in either card stylesheet, and never set `background` /
  `border-color` / `color` / `opacity` on `.sta2e-player-reroll` or
  `.sta2e-make-own-luck`** — `_armCardSelection()`
  ([combat-hud-core.js](scripts/combat/combat-hud-core.js)) owns those four while an
  ability is armed and round-trips the button through `style.cssText`. Layout properties
  are safe, and so is `opacity` on a child span (which is how `.sta2e-rr-cost` dims).
- **`.sta2e-working-actions` stays a plain block.** The reroll tray is appended to
  `armBtn.closest(".sta2e-working-actions")` and must land *below* the buttons, so the
  grid goes on the inner `.sta2e-task-rerolls` wrapper (slim puts that class on its
  `.tcs-btns`). That grid rule is written with a doubled-class selector so it outranks
  `.tcs-btns`'s column flex on **specificity rather than stylesheet order**.
- **The armed marker targets `.sta2e-rr-name`, not the button.** Reroll buttons are two
  block spans — name, plus a `cost` line for the few abilities that charge something —
  so prefixing the button's own `innerHTML` would drop `▶` onto a line of its own.
  `_armCardSelection` also reads `data-filled` there: a filled button inverts to a lit
  key when armed, because darkening one key in a row of lit ones reads as disabled.

**The TOS Console Viewer skin.** Under `tos-panel` the card is rendered by
[task-card-tos.js](scripts/task-card-tos.js) (shape in
[styles/task-card-tos.css](styles/task-card-tos.css)) **whatever `taskCardStyle` says** —
classic and slim are both LCARS shapes. It takes the same prepared view the slim skin
does (`skinView` in `buildPlayerRollCardHtml`), so the three skins cannot drift in
content: a gunmetal housing with indicator lamps, curved CRT screens for the dice and
the dot-leader readout, and raised backlit keys. It keeps the slim skin's DOM contract
(wrappers, `diceRow` dice with their `<img>`, every button class and data-*), and two
details of its own:

- **A key's colour is entirely inline** (`keyStyle`); the bevel is a `box-shadow`, which
  `_armCardSelection` never touches, so an armed key keeps its 3D look. Every key carries
  `data-filled="1"` so arming lights it yellow instead of darkening it.
- **The `.tct-key` rules are three classes deep**, to outrank task-card.css's shared
  two-class padding rules on specificity. `box-sizing: border-box` is load-bearing:
  "Completed" and "Applied to" are `<div>`s, which otherwise overflow at `width:100%`.

Covered by [tests/tos-cards.mjs](tests/tos-cards.mjs); `--preview out.html` renders every
state against the real stylesheets.

**The TMP Console Monitor skin.** Under `tmp-console` the card is rendered by
[task-card-tmp.js](scripts/task-card-tmp.js) (shape in
[styles/task-card-tmp.css](styles/task-card-tmp.css)), again whatever `taskCardStyle`
says and from the same `skinView`. The design source is `docs/tmp-card-mockups.html`
(Concept D and its coverage check): a grey duty panel with a header plate, monitor
screens with bracketed blocks and segmented meters (6–10 segments, the number always
shown), and backlit lens keys. Same DOM contract as TOS, plus two rules that came out of
checking the design against `_armCardSelection`:

- **The button is the lens, label inside it.** That function repaints the button itself
  and prefixes `.sta2e-rr-name`, so a lens drawn as a child with the label engraved below
  it (as the first mockups had) could not show the armed state. Colour is inline
  (`lensStyle`); the bezel ring is a `box-shadow` and the sheen an `::after`.
- **Every `.sta2e-working-actions` section is a dark key bed** (`.tmc-bed`). The reroll
  tray is injected with inline `LC.yellow` text on a near-transparent background, which
  is unreadable on the light grey panel and cannot be overridden without `!important`.

Its fonts are bundled in `fonts/tmp/` (Jost, Michroma, Share Tech Mono, SIL OFL, licence
texts beside them) and declared in task-card-tmp.css under `STA2e …` family names, which
the chat frame's TMP rules reuse. Covered by [tests/tmp-cards.mjs](tests/tmp-cards.mjs),
which also has `--preview`.

**The ENT Bridge Touchscreen skin.** Under `ent-panel` (`isEntTheme`) the card is
rendered by [task-card-ent.js](scripts/task-card-ent.js) (shape in
[styles/task-card-ent.css](styles/task-card-ent.css)), whatever `taskCardStyle` says and
from the same `skinView`, with the same DOM contract. The design source is
`docs/ent-card-mockups.html` (Concept A): the NX-01 bridge displays — navy glass with a
faint grid, a line-art outline with two chamfered corners, the title on a rule with a cut
tab carrying the state, dice in bracketed wells, each readout a value over a hairline bar
(one shared scale, with the Difficulty ticked on the Successes bar), and tab keys with a
coloured edge. The frame colour gives the state: blue working, grey assist, green passed,
red failed. Three things it rests on:

- **The outline is not a border.** A `clip-path` cuts a real border off the diagonal, so
  the root is filled with `--tec-c`, padded 1px, and the glass is a second clipped box
  (`.tec-in`) inside it. Both builders emit that inner wrapper.
- **Keys are tabs, not filled keys: no `data-filled`.** Their colour is inline
  (`keyStyle`: the edge is a stop in the background gradient, plus `border-color` and
  `color`); the stylesheet gives the border a width and a style only. Arming therefore takes
  `_armCardSelection`'s unfilled path — yellow outline and text on dark glass — and
  restoring `cssText` brings the edge back.
- **The footer's hex run is decoration**, `dataStream(title)`, stable per title so a
  re-render does not flicker it.

Rajdhani is bundled in `fonts/ent/` (SIL OFL, licence beside it) as `STA2e Rajdhani`; the
numbers use the `STA2e Share Tech Mono` that task-card-tmp.css declares. Chat bodies are
zoomed 1.1 for the same reason the TNG ones are. Covered by
[tests/ent-cards.mjs](tests/ent-cards.mjs), which also has `--preview`.

**The Klingon Targeting Scope skin.** Under `klingon` (`isKlingonTheme`) the card is
rendered by [task-card-klingon.js](scripts/task-card-klingon.js) (shape in
[styles/task-card-klingon.css](styles/task-card-klingon.css)), whatever `taskCardStyle`
says and from the same `skinView`, with the same DOM contract. The design source is
`docs/klingon-card-mockups.html` (Concept C): the film-era Klingon bridge — a dim red
housing round a green-black phosphor scope (scanlines, a faint reticle, corner marks),
the viewer's inverted triangle as the header lamp carrying the Difficulty (`D3`), dice in
hexagonal cells, a meter of interlocking triangles on the Successes row (the Difficulty
red at its head, 6–20 long), and backlit plates cut wider at the top. **The card's state
is the scope's phosphor (`--tkc-c`), not the housing**: green working, amber assist, gold
passed, red failed. A confirmed result carries a flavour word after the rules term —
*Qapla'* passed, *bIlujpu'* failed. Four things it rests on:

- **Keys are filled plates: every one carries `data-filled="1"`**, so arming lights it
  yellow. Their colour is inline (`keyStyle`: a top-lit gradient as the `background`,
  ink chosen by luminance).
- **The readout and dice sit on the scope; the keys sit below it on the housing**, so the
  reroll tray lands on the housing too. Its Cancel is written in the theme's `textDim`
  (#662200), invisible there, and its colour is out of reach without `!important`, so
  the stylesheet brightens it with a `filter`.
- **The hex cell is a `::before` behind the die, not a `clip-path` on it**, which would
  clip the outline and glow `setCardDieState` writes on a selected die.
- **Two die colours are Klingon-specific** in npc-roller.js. A crit is gold
  (`critDieColour`) — the primary is the same red as a complication — and a success is
  the scope's phosphor (`successDieColour`) — the token green is an olive that reads
  dimmer than a miss on the scope. Every die renderer in that file uses both, the
  dialog's pips and pickers as well as the card's `diceRow`; other green text keeps
  the token.

Chakra Petch is bundled in `fonts/klingon/` (SIL OFL, licence beside it) as `STA2e Chakra
Petch`; the numbers use `STA2e Share Tech Mono`. The dice roller wears the same frame
(see Dice Roller Skins). Covered by [tests/klingon-cards.mjs](tests/klingon-cards.mjs),
which also has `--preview`.

**The Romulan Raptor Wing skin.** Under `romulan` (`isRomulanTheme`) the card is
rendered by [task-card-romulan.js](scripts/task-card-romulan.js) (shape in
[styles/task-card-romulan.css](styles/task-card-romulan.css)), whatever `taskCardStyle`
says and from the same `skinView`, with the same DOM contract. The design source is
`docs/romulan-card-mockups.html` (Concept A): the Romulan Stardate HUD opened out — cold
green on a fine grid, diamond separators, nothing round. The header is the warbird head-on,
two swept wings (clip-paths on empty `<i>`s) rising out of the underlined title, with the
state on a diamond line under it. Dice sit in hexagonal wells, readouts are chamfered cells
(Momentum gold, complications red), Successes against Difficulty is a row of diamonds (the
Difficulty red at its head, 6–16 long), and the result is a full-width hex plate. The frame
colour (`--trw-c`) gives the state: green working, sage assist, gold passed, red failed. A
pass carries the flavour word *mnhei'sahe* after the rules term; a fail carries none. Three
things it rests on:

- **Keys are edged, not filled: no `data-filled`.** A key is dark glass with a 3px end in
  its colour at each side (`keyStyle`: stops in the background gradient, plus
  `border-color` and a lightened `color`); the hex `clip-path` turns the ends into
  chevrons. Arming takes `_armCardSelection`'s unfilled path — yellow text on dark glass —
  as ENT's tabs do, and restoring `cssText` brings the ends back.
- **The keys sit inside `.trw-body`, under the readout**, unlike Klingon's (which sit on
  the housing below the scope): the whole card is one gridded black.
- **Two die colours are Romulan-specific** in npc-roller.js. The primary (`#22aa44`) is the
  same green as a success, so a crit is gold (`#d8c050`, `critDieColour`), and a success
  is the brighter `#5cf09a` (`successDieColour`), since the token green reads dim beside
  the gold.

Oxanium is bundled in `fonts/romulan/` (SIL OFL, licence beside it) as `STA2e Oxanium` —
a variable font, so one file covers weights 500–700; the numbers use `STA2e Share Tech
Mono`. The dice roller wears the same frame (see Dice Roller Skins). Covered by
[tests/romulan-cards.mjs](tests/romulan-cards.mjs), which also has `--preview`.

The card carries **no emoji**; the surviving glyphs are functional and monochrome (`★★`
on a crit die, `▶` armed, `→` on Add to Task Roll). The roller *dialog* carries none
either, in any era — content, footer labels and the text its wiring writes at runtime
(`✓ ✗ ★ ↺` stay). The static `buildChatCard` summary, the Rally card and the GM
re-roll chat message still use theirs.

### Dice Roller Skins

The Adv. Dice Roller dialog (`buildDialogContent` in npc-roller.js) wears each era's
chat card look; the design source for the first six is `docs/roller-mockups.html`, and the
Klingon and Romulan ones follow their chat cards (`docs/klingon-card-mockups.html`, Concept C;
`docs/romulan-card-mockups.html`, Concept A).
One module, [roller-skin.js](scripts/roller-skin.js), holds the shared pass and one frame
per era, and `rollerSkin()` names the one the active theme wears:

| skin | themes | frame | shape |
|---|---|---|---|
| `tng` | `lcars-tng`, `lcars-fc` | the task card's bracket frame (`bracketTop` / `bracketBottom`, `.tbc`) | [roller-tng.css](styles/roller-tng.css) |
| `tos` | `tos-panel` | the Console Viewer housing — header and lamps, **one** CRT, strut, keys | [roller-tos.css](styles/roller-tos.css) |
| `tmp` | `tmp-console` | the TMP card's own markup — duty panel, plate and tag, **one** monitor (border cyan / green / magenta by state), key bed | [roller-tmp.css](styles/roller-tmp.css) |
| `tmpmon` | `tmp-monitor` | the same plus `.sta2e-task-card--tmpmon`, code tab (`SET` / `OK` / `NEG`) and ticks; tmp-monitor.css repaints it | [roller-tmp.css](styles/roller-tmp.css) |
| `ent` | `ent-panel` | the card's `.tec` touchscreen — chamfered outline, title with ticks and a `Setup` / `Rolled` tab, hex footer; colour blue / green / red by state. Content straight on the glass; in setup each section is a bracketed well | [roller-ent.css](styles/roller-ent.css) |
| `klingon` | `klingon` | the card's `.tkc` Targeting Scope — red housing, title with its `Setup` / `Rolled` code and the triangle lamp, **one** scope for the whole content (phosphor green / gold / red by state), plate keys below on the housing | [roller-klingon.css](styles/roller-klingon.css) |
| `romulan` | `romulan` | the card's `.trw` Raptor Wing — wings round the title, `Setup` / `Rolled` on the diamond line, content straight on the grid inside `.trw-scrollwrap` (green / gold / red by state), hex keys below a rule, and the **scroll cues** | [roller-romulan.css](styles/roller-romulan.css) |

The themes outside these (Starfleet Blue) get `null` and the LCARS
dialog unchanged.

**Scroll cues (Romulan).** Eras in `SCROLL_CUES` (roller-skin.js) get
`wireRollerScroll`, called by `seatRollerFooter` after render, on top of the shared
`.tbr-screen` scrolling: a fade at whichever edge has more content (`data-up` /
`data-down` on the screen's parent, `.trw-scrollwrap`), a "▼ n more" chip above the keys
counting the captions still below the fold (clicking scrolls to the next), and, in the setup
phase with three or more captions, a sticky `.tbr-jump` strip of section keys built from
the `.tbr-head` captions the content already emits — it scrolls to a section and lights the
one in view. A caption's label is its first `<span>` when it has one (the Ship Pool header
also holds its Manage key). Everything is added inside the frame after render, so the
content and its wiring are untouched; positions are measured against the screen, so they
hold however the content nests its sections. Opting another era in is one `SCROLL_CUES`
entry plus its fade, chip and strip rules — the screen's parent must be a positioned flex
column, as `.trw-scrollwrap` is. Covered by [tests/roller-skins.mjs](tests/roller-skins.mjs)
against a small DOM stub. Adding an era is a frame
function, a `FRAMES` and a `FOOTER_PAINT` entry, a `rollerSkin()` case and a stylesheet.

**Wrap, never replace — the chat card frame's rule, for the same reason.** The content
is ~1100 lines of conditional markup, and `_wireSetupInputs` / `_wireDiePips` find every
control by id and write `display`, `opacity` and `innerHTML` into it at runtime. So
`openDialog` passes the built content through `skinRollerHtml`, which runs
`rollerBodyHtml` — one body pass for every era, stripping only what made each element
LCARS and stamping `tbr-ctl` (fields), `tbr-plate` (1px-bordered boxes), `tbr-note`
(thick left border) and `tbr-key` (buttons, colour lifted into `--tbr-a` / `--tbr-ink`)
— and puts the result in the era's frame. Checkbox, radio and range inputs keep their old
`accent-color` as `--tbr-a`, which is how the Complication range stays red. An era's
stylesheet draws only those `tbr-*` classes. Five things it rests on:

- **Three changes live in buildDialogContent itself, because a pass cannot regroup
  markup.** `sectionHeader` emits a bare `.tbr-head` under any skin (TNG's setup phase
  draws it and the element right after it as one stadium strip — so a section's body must
  stay the header's next sibling); the sheet-mode Ship Pool header does the same with its
  Manage key; and the Targeting Solution system keys repaint through `--tbr-a` instead
  of inline fills, since an inline wash would beat the key's fill.
- **TOS puts the whole content on one CRT, not a screen per section** (the mockup had
  one per section). The content leaves things between sections — the weapon line,
  breach banners, the trait list — coloured for black, which would be unreadable on the
  grey housing. Its root carries `.sta2e-task-card--tos` so the card's own header, lamp,
  CRT and strut rules apply, but **not `.sta2e-task-card`**: task-card.css's shared
  button rules hang off that, so roller-tos.css restates the housing instead.
- **The TMP and ENT roots DO carry `.sta2e-task-card`**, unlike TOS: every TMP Monitor card rule
  hangs off `.sta2e-task-card.sta2e-task-card--tmp.sta2e-task-card--tmpmon`, so without it
  the monitor theme would get none of its repaint. What comes with it from task-card.css
  only rounds buttons, which roller-tmp.css outranks. Their footer keys also take the
  card's own `.tmc-key .tmc-key--big` (`footerKeyClasses`), so the lens and the monitor's
  numbered outline come straight from the card stylesheets. One roller-tmp.css covers both
  themes, monitor rules one class deeper, the task-card-tmp / tmp-monitor layering. ENT's
  footer keys likewise take the card's `.tec-key` tab.
- **ENT's indicators ignore the content's accent** and always fill yellow: the ent-panel
  tokens include near-black colours (secondary `#3d3d3d`, red `#9b0000`), which as an
  accent would draw a lit indicator looking unlit. **Klingon's do the same** for the same
  reason (#662200, #884400): hexagonal cells — a rim fill under an inset `::before`,
  since a `clip-path` would cut off any border — that light gold. Its range pointer is
  the exception and keeps `--tbr-a`, so the Complication range stays red. **Romulan's**
  are diamonds (a rotated box, outlined in the frame colour) that light jade, for the
  same reason (#226633, #1a6633); its range thumb is a diamond in `--tbr-a`.
- **A crit die is coloured by `critDieColour()`, never `LC.primary` directly.** Every die
  renderer in npc-roller.js (the dialog's pips and pickers, the chat summary, and the
  Working Results card's shared `diceRow`) used the theme's primary for a crit, and
  ent-panel's primary is the panel grey `#c7c7c7` — beside a miss's `#aaa` a crit read
  as a miss. Under ENT it is gold (`#f0b400`, ENT.amber), under Klingon gold too
  (`#ffd84a`, its primary being the complication red), under Romulan gold
  (`#d8c050`, its primary being the success green); every other theme keeps its
  primary. **A success likewise goes through `successDieColour()`**, the token green
  everywhere except Klingon's scope phosphor and Romulan's brighter `#5cf09a`.
- **The content root's own fill goes** (the pass drops `background` from
  `#sta2e-npc-roller`), so the CRT's glow and the monitor's grid show behind it.
  So do its inline `max-height` and `overflow`: **the frame's `.tbr-screen` is
  the only thing that scrolls**, and the keys slot always sits outside it.
  [roller.css](styles/roller.css) makes the window a flex column down to that
  screen, so under core's own window cap (100vh less 1.5 hotbars, overflow
  hidden) the screen gives way instead of the keys being clipped off a short
  display. TNG's keys therefore get their own `.tbr-keys` inside `.tbc-body`.
  Two things keep that true: the rule pins `overflow-x: hidden` too (set alone,
  `overflow-y` leaves the other axis `auto`, and Klingon's content, 1px wider than the
  scope, drew a horizontal scrollbar), and an era stylesheet that sets `overflow` on its
  screen element must not outrank it — tmp-monitor.css makes the card's `.tmc-scr`
  `overflow: visible` four classes deep, so roller-tmp.css restates the scrolling for the
  monitor inside `.sta2e-roller-win`. Check by capping a roller window's height in the
  `--preview` page: every skin must scroll with its keys still inside.
- **Die pips are buttons and must not become keys** — the pass skips `.sta2e-die-pip`,
  whose glow is the reroll hint.
- **Don't use `stripDecorativeEmoji` alone on dice text.** Its U+2600–26FF range covers
  ★, the crit mark; the roller's `stripEmoji` keeps ★/☆. (The chat frames' TOS and ENT
  passes still eat ★ — a known gap in the shared helper.)
- **The footer is moved, not restyled in place.** Roll / Resolve / Cancel are core's
  DialogV2 `.form-footer`; `seatRollerFooter` moves it into the frame's
  `[data-roller-keys]` element after render (still inside the `<form>`, which is all
  core's button handling needs), drops icons and emoji, tags the window
  `sta2e-roller-win--<skin>`, and paints each key inline through `footerKeyStyle` — the
  first button is the main action (TNG peach, TOS, TMP and ENT green, Klingon gold),
  Cancel is always the dim key. TOS takes its colours from task-card-tos.js's
  `tosKeyStyle`, TMP from task-card-tmp.js's `tmpLensStyle` / `tmpMonitorKeyStyle`, ENT
  from task-card-ent.js's `keyStyle`, Klingon from task-card-klingon.js's `keyStyle`
  (its footer keys also take the card's `.tkc-key` plate shape).

Covered by [tests/roller-skins.mjs](tests/roller-skins.mjs), which lifts the **real**
`buildDialogContent` out of npc-roller.js into a vm (missing module-level helpers are
loaded from the source on first `ReferenceError`), renders both phases, checks that
every id, data-* value, content class and `display:none` survives the pass, and checks
each frame. `--preview` renders both phases in every skinned era against the real
stylesheets.

### Task Maker

The GM-side dialog that authors task cards ([task-maker.js](scripts/task-maker.js), a
`DialogV2`), with three tabs — Normal, Extended and **Opposed**, the last supplied by
[opposed-panel.js](scripts/opposed-panel.js). Shape lives in
[styles/task-maker.css](styles/task-maker.css); the renderers emit classes and colour
only, exactly as the card stylesheets do.

- **The renderers must emit no inline `border-radius`, and no inline `display`.** Inline
  beats any selector — that is the trap `chat-card-frame.js`'s `unroundButtons()` exists to
  undo, and the whole dialog used to be committed to it. Colour still arrives inline: the
  root stamps `getLcCssVars("tmk")`, and per-element accents ride on one custom property,
  **`--tmk-a`** (the counterpart of `--tcs-a` and `--ccf-c`). Both files carry a small set
  of markup helpers — `panelBar`, `field`, `numInput`, `pillButton`, `clearKey` —
  **duplicated rather than shared**, because `opposed-panel.js` must stay a leaf (it already
  keeps its own `esc` and `clampInt` for the same reason).
- **Tab switching is CSS.** The container carries `data-mode`, and the stylesheet owns both
  which panels are hidden and the parameter grid's track list. `applyModeVisibility` only
  writes that attribute, toggles `is-active` on the tab keys and re-fits the window. It
  replaced a table that stored a *guessed* display value per element and wrote it back on
  every switch. For the same reason the checkbox-driven field rows toggle `el.hidden`, which
  a doubled-root rule (`.sta2e-task-maker.sta2e-task-maker [hidden]`) outranks the grid
  display rules with — a `style.display` write would put them out of the stylesheet's reach
  permanently.
- **Every grid track carries a `minmax(0, …)` floor and every control a `min-width: 0`.**
  This is what fixed the columns jumping on a tab switch: `selectStyle()` in
  `lcars-theme.js` sets no width (unlike `inputStyle()`), so a `<select>` took its widest
  option as a min-content floor — "No difficulty change", "Timed Challenge" — and bare `1fr`
  is `minmax(auto, 1fr)`, so the track grew and the grid overflowed rather than shrinking.
  The shared helpers in `lcars-theme.js` are used by a dozen other modules and were
  deliberately left alone; the fix is scoped to this stylesheet.
- **The dialog is resizable, so narrow reflow uses `@container`, not `@media`** — the
  viewport width is the wrong signal. `.sta2e-task-maker` is the `container-type:
  inline-size` context.
- **The spine is a root background gradient, not an element.** The root scrolls
  (`max-height: 72vh`), and an absolutely positioned spine inside a scroll container scrolls
  away and resolves `bottom: 0` against the visible box, so it cannot span a tall Extended
  tab. A background on the scroll container is painted against the border box and does not
  scroll. `styles/opposed-task.css` draws its spine the same way. The panel bars are the
  `.tcf-bar` construction from [task-card.css](styles/task-card.css) — pulled out over the
  spine, with `radial-gradient` concave fillets above and below. Those fillets are why
  `--tmk-bar-c` is set on the bar rather than the colour only being used as a `background`:
  a gradient cannot read a colour back out of `background`.
- **The chrome is one solid colour, and the root is square with no border.** The spine, every
  panel bar and all three tab keys take `--tmk-primary`; `panelBar()` takes no accent and the
  tab keys emit no inline `--tmk-a`. A hue per section was tried first and read as a muddle —
  the panels sit a few pixels apart, so the bars are seen as one column, and the spine's
  secondary/tertiary bands showed through the gaps as olive and pale-cream smudges. Sections
  are told apart by their labels, and the selected tab by its filled state. Per-element
  `--tmk-a` accents survive on *controls* (slot buttons, sliders, numeric fields, well
  titles), where they mark meaning — the two Opposed sides, for instance. The panel bodies,
  the masthead body and the tab strip carry **no border either** — they are dark blocks
  hanging under their bar, and an outline round each one fought the bars for attention.
- **The top-left elbow is rounded on the root, not on the masthead bar** (`--tmk-elbow`,
  with the root's other three corners square and `padding-top: 0`). The spine is the root's
  *background*, so it paints underneath that corner: rounding the bar alone reveals spine
  orange in the cutaway instead of a curve. Clipping at the root takes the spine and the bar
  together, which is what makes them read as one elbow. `padding-top: 0` is load-bearing —
  any top padding puts a square-topped 12px spine stub above the bar. The masthead's
  `::before` fillet is suppressed for the same reason: with nothing above it, it drew a hook
  floating in that corner.
- **`state._app` is the dialog**, stashed by `openTaskMakerSetup` so every path that changes
  the content's height can call `setPosition({height:"auto"})` — `refitDialog`. `DialogV2`
  sizes itself once at render, and the three tabs differ enormously in height. Safe to hang
  on the state object because `saveLastSettings` and `postTaskRequestCard` both build
  explicit payloads rather than spreading state.

`opposed-panel.js` keeps **every `.op-*` class name** — its own wiring and the resolution
side of [opposed-task.js](scripts/opposed-task.js) select on them; the `.tmk-*` classes sit
alongside. The `.sta2e-opposed-setup` rules in `styles/opposed-task.css` remain orphaned and
must stay that way: they are written for a full dialog root and would draw a second frame
inside this one.

Out of scope by choice: the DialogV2 window chrome (titlebar, Cancel / Post Card footer),
and the chat cards this file posts — those still carry `border-radius:2px` inline and go
through `lcarsChatCard`.

### Supporting Files

| File | Purpose |
|------|---------|
| [scripts/crew-manifest.js](scripts/crew-manifest.js) | Bridge station assignments, officer stats |
| [scripts/ship-crew-tab.js](scripts/ship-crew-tab.js) | The Crew tab on the starship and small-craft sheets — ship's company and bridge stations. A view only; every rule is in `crew-manifest.js` |
| [styles/ship-crew-tab.css](styles/ship-crew-tab.css) | Shape for that tab; colours from the sheet's own `--sta-*` palette variables |
| [scripts/combat/acting-officer.js](scripts/combat/acting-officer.js) | `resolveActingOfficer` — which manned officer is taking a station's action. The only correct way to pick one; never index `getStationOfficers(...)[0]` |
| [scripts/weapon-configs.js](scripts/weapon-configs.js) | Weapon config registry, `buildWeaponContext`, fire functions |
| [scripts/token-conditions.js](scripts/token-conditions.js) | STA combat conditions (add/remove/query) |
| [scripts/task-card-slim.js](scripts/task-card-slim.js) | Slim LCARS skin for the Working Results task card (`taskCardStyle`) |
| [scripts/task-card-tos.js](scripts/task-card-tos.js) | TOS Console Viewer skin for the task card — used for `tos-panel` regardless of `taskCardStyle`. Imports only `lcars-theme.js` |
| [styles/task-card-tos.css](styles/task-card-tos.css) | Shape for that skin — housing, lamps, CRT screens, keys |
| [scripts/task-card-tmp.js](scripts/task-card-tmp.js) | TMP Console Monitor skin for the task card — used for `tmp-console` regardless of `taskCardStyle`. Imports only `lcars-theme.js` |
| [styles/task-card-tmp.css](styles/task-card-tmp.css) | Shape for that skin — panel, monitors, meters, key bed, lenses — and the `@font-face` rules for `fonts/tmp/` |
| [scripts/task-card-tng.js](scripts/task-card-tng.js) | TNG Bracket Console skin for the task card — used for `lcars-tng` regardless of `taskCardStyle` — and the `bracketTop` / `bracketBottom` frame markup the chat card frame reuses. Imports only `lcars-theme.js` |
| [styles/task-card-tng.css](styles/task-card-tng.css) | The bracket frame (`.tbc`, shared with the TNG chat frame), the task card's strips, gauges and keypad, and the `@font-face` rule for `fonts/tng/` (Antonio) |
| [scripts/tos-sheet-theme.js](scripts/tos-sheet-theme.js) | Tags the 2e actor sheets for the TOS, TMP, ENT, Klingon or Romulan overlay — `registerTosSheetTheme`, `refreshTosSheets`. Imports only `lcars-theme.js` |
| [styles/tos-sheet.css](styles/tos-sheet.css) | The TOS overlay for the character, NPC, supporting, starship and small craft sheets (native CSS nesting) |
| [styles/tmp-sheet.css](styles/tmp-sheet.css) | The TMP overlay for the same five sheets, structured like tos-sheet.css |
| [styles/ent-sheet.css](styles/ent-sheet.css) | The ENT Bridge Touchscreen overlay for the same five sheets, structured like tmp-sheet.css |
| [styles/klingon-sheet.css](styles/klingon-sheet.css) | The Klingon Targeting Scope overlay for the same five sheets, structured like ent-sheet.css |
| [styles/romulan-sheet.css](styles/romulan-sheet.css) | The Romulan Raptor Wing overlay for the same five sheets, structured like klingon-sheet.css |
| [styles/tmp-monitor.css](styles/tmp-monitor.css) | The TMP Monitor theme for the Stardate HUD, the task card and the chat frame — repaints the TMP markup from its modifier classes |
| [styles/tmp-monitor-sheet.css](styles/tmp-monitor-sheet.css) | The TMP Monitor repaint of the TMP sheet overlay |
| [scripts/task-card-ent.js](scripts/task-card-ent.js) | ENT Bridge Touchscreen skin for the task card — used for `ent-panel` regardless of `taskCardStyle` — and the `entHead` / `entFoot` frame markup the chat card frame reuses. Imports only `lcars-theme.js` |
| [styles/task-card-ent.css](styles/task-card-ent.css) | The touchscreen frame (`.tec`, shared with the ENT chat frame), the task card's wells, readout bars and tab keys, the `ccf-ent-*` body parts, and the `@font-face` rules for `fonts/ent/` (Rajdhani) |
| [scripts/task-card-klingon.js](scripts/task-card-klingon.js) | Klingon Targeting Scope skin for the task card — used for `klingon` regardless of `taskCardStyle` — and the `klingonHead` markup the chat card frame reuses. Imports only `lcars-theme.js` |
| [styles/task-card-klingon.css](styles/task-card-klingon.css) | The housing and scope (`.tkc`, shared with the Klingon chat frame), the task card's hex dice cells, triangle meter and plates, the `ccf-kli-*` body parts, and the `@font-face` rules for `fonts/klingon/` (Chakra Petch) |
| [scripts/task-card-romulan.js](scripts/task-card-romulan.js) | Romulan Raptor Wing skin for the task card — used for `romulan` regardless of `taskCardStyle` — and the `romulanHead` markup the chat card frame and the dice roller reuse. Imports only `lcars-theme.js` |
| [styles/task-card-romulan.css](styles/task-card-romulan.css) | The Raptor Wing frame (`.trw`, shared with the Romulan chat frame and roller), the task card's hex wells, chamfered cells, diamond meter and edged hex keys, the `ccf-rom-*` body parts, and the `@font-face` rule for `fonts/romulan/` (Oxanium) |
| [scripts/chat-card-frame.js](scripts/chat-card-frame.js) | `lcarsChatCard` — the TNG Bracket Console frame every other chat card shares, and the TOS, TMP, ENT, Klingon and Romulan frames. Imports only `lcars-theme.js`, `task-card-tng.js`, `task-card-ent.js`, `task-card-klingon.js` and `task-card-romulan.js`; `legacy` thunk keeps the other eras frozen |
| [styles/chat-card.css](styles/chat-card.css) | Shared chat card rules and the TOS / TMP frames; the TNG brackets live in task-card-tng.css |
| [styles/task-card.css](styles/task-card.css) | Shape-only CSS for the task card — frame radius per era, the two-column reroll grid |
| [scripts/roller-skin.js](scripts/roller-skin.js) | Era skins for the Adv. Dice Roller dialog — the shared body pass, one frame per era (TNG / First Contact, TOS, TMP Console, TMP Monitor, ENT, Klingon, Romulan), footer seating, and the Romulan scroll cues (`wireRollerScroll`). Imports only `lcars-theme.js`, the task card skins and `chat-card-frame.js` |
| [styles/roller-tng.css](styles/roller-tng.css) | Shape for the TNG roller skin — section strips, stadium fields, pill indicators, range, keys, the footer keypad |
| [styles/roller-tos.css](styles/roller-tos.css) | Shape for the TOS roller skin — housing, section captions on the CRT, amber readout fields, indicator lamps, backlit keys |
| [styles/roller-tmp.css](styles/roller-tmp.css) | The roller's form parts for both TMP skins — captions, amber typed windows, lens indicators, lens keys; the monitor's outlined versions one class deeper |
| [styles/roller-ent.css](styles/roller-ent.css) | The roller's parts for the ENT skin — bracketed section wells, underlined mono fields, yellow indicators, edge tabs |
| [styles/roller-klingon.css](styles/roller-klingon.css) | The roller's parts for the Klingon skin — captions led by the inverted triangle, underlined mono fields, hexagonal gold indicators, a triangle range pointer, backlit plates, the scope's scrollbar |
| [styles/roller-romulan.css](styles/roller-romulan.css) | The roller's parts for the Romulan skin — diamond-led captions, underlined mono fields, diamond indicators, edged hex keys, and the scroll cues: the wrapper's fades, the "more" chip, the sticky jump strip |
| [scripts/task-maker.js](scripts/task-maker.js) | The GM's task-authoring dialog — Normal / Extended / Opposed tabs, the posted request card, extended-task resolution |
| [scripts/opposed-panel.js](scripts/opposed-panel.js) | The Opposed Task tab's markup and wiring. A leaf by necessity — it may import only `lcars-theme.js` and `ship-pool.js` |
| [styles/task-maker.css](styles/task-maker.css) | Shape-only CSS for the Task Maker dialog and its pickers — spine, elbow bars, `[data-mode]` tab visibility, fluid grids, container queries |
| [scripts/transporter.js](scripts/transporter.js) | Transporter tab of the spawn window — queue, beam buffer, beam-in/out VFX |
| [scripts/ship-spawner.js](scripts/ship-spawner.js) | Ships tab of the spawn window — fleet queue (the shared `spawn-queue.js` widget), formation, warp arrival |
| [scripts/spawn-window.js](scripts/spawn-window.js) | The LCARS console shell all three tabs render into — frame, rail, tab keys, drag |
| [scripts/spawn-chrome.js](scripts/spawn-chrome.js) | Markup helpers the three tabs share — columns, panels, fields, rail keys. A leaf; it is what enforces the no-inline-geometry rule |
| [styles/spawn-window.css](styles/spawn-window.css) | Shape-only CSS for the spawn console — rail, keys, fields, queue, buffer, per-era radii |
| `assets/spawn-frame-top.svg` / `-bottom.svg` | The frame artwork, worn as a `mask-image` so it still recolours per era. Inkscape-wrapped raster — no path to fill, which is why it is masked rather than tinted; the stylesheet's column positions are measured off it |
| [scripts/q-spawner.js](scripts/q-spawner.js) | Q tab of the spawn window — uncapped snap in/out, hold buffer, Q Flash Move |
| [scripts/q-actions.js](scripts/q-actions.js) | Q Flash Move and Snap Out + Hold — shared by the Q tab and the Token HUD |
| [scripts/token-toolkit-hud.js](scripts/token-toolkit-hud.js) | The module's **only** Token HUD control — the arrowhead, the drill-down menu, and the section registry |
| [scripts/token-hud-util.js](scripts/token-hud-util.js) | Token HUD plumbing — `buildHudControl`, `buildHudFlyout`, `buildHudItem`, `resolveHudToken`, `toggleHudFlyout`. A leaf; the sections import the row builder from here |
| [scripts/ship-command-hud.js](scripts/ship-command-hud.js) | Ship Command section — warp, tractor, scan, cloak, shields. Also owns `isShipActor`, the widest of the ship tests |
| [scripts/token-weapon-hud.js](scripts/token-weapon-hud.js) | Weapons section — the weapon grid and the Hit / Miss / roller strip. The only stateful section |
| [scripts/q-hud.js](scripts/q-hud.js) | Q section of the toolkit menu, GM-only, every token type |
| [scripts/appearance-hud.js](scripts/appearance-hud.js) | The Token HUD's own Appearance button — looks as a three-across card grid (Original first) under an icon toolbar (Random, Manage). Offered to players on tokens they own. Gear moved to the arrowhead (gear-hud.js) |
| [scripts/token-maker.js](scripts/token-maker.js) | The Token Maker window — framing, shape/brush/magic masks, ring modes, save next to the portrait |
| [scripts/token-maker-compose.js](scripts/token-maker-compose.js) | Token Maker maths — subject transform, shapes, flood fill, file naming. A leaf with **no imports** |
| [scripts/starfleet-ring.js](scripts/starfleet-ring.js) | Registers the Starfleet Metal Ring and Starfield Ring dynamic ring configurations, and moves worlds off retired ring ids |
| [scripts/webp-convert.js](scripts/webp-convert.js) | `saveAsWebp` — a WebP copy of a PNG/JPEG saved beside it (world-folder fallback), skipped when not smaller. Used by the Appearance Manager's convert keys |
| [scripts/file-storage.js](scripts/file-storage.js) | Which FilePicker storage a path lives in — local `data`, The Forge's `forgevtt` Assets Library, or an S3 bucket — plus `uploadFile` (creates parent folders) and `browseFolder`. A leaf with **no imports**. The Token Maker and art browser use it, chiefly so a portrait that is a Forge Assets Library or S3 URL gets its token saved beside it. **On The Forge every `browse` is a rate-limited Forge API call** (`assets/browse`, ~50/min before its rate monitor complains), so the art browser indexes an Assets Library root with ONE `recursive: true` browse and only walks folder by folder as a fallback, capped at 150 folders there — walking the whole library one folder per call kept the API pinned for minutes. The other generated-image savers hard-code `"data"`, which works on The Forge in practice (uploads land in the Assets Library) — no need to convert them. Covered by [tests/file-storage.mjs](tests/file-storage.mjs) |
| [scripts/token-frames.js](scripts/token-frames.js) | Built-in baked ring frames for the Token Maker (nineteen, from Solid Band to Bat'leth) in any colour, with each frame's opening and pip/emblem placement. Every frame is checked in [tests/token-frames-browser.html](tests/token-frames-browser.html), served from the module root |
| [scripts/token-emblems.js](scripts/token-emblems.js) | Token Maker emblems — built-in vector commbadges, the `tokenEmblems` library, PNG→WebP conversion, the badge-disc drawing |
| [tools/starfleet-ring-atlas.js](tools/starfleet-ring-atlas.js) | Browser-run generator for `assets/rings/*` — not loaded by the module |
| [styles/token-maker.css](styles/token-maker.css) | Shape for the Token Maker |
| [styles/appearance.css](styles/appearance.css) | Shape for the Appearance Manager, art browser, sheet Wear toggle and HUD thumbnails |
| [styles/sta-palette-fix.css](styles/sta-palette-fix.css) | TEMPORARY: undoes sta 2.8.0's unscoped `.palette` rule that hid every Token HUD palette. Delete when the system fixes it |
| [scripts/deflector-hud.js](scripts/deflector-hud.js) | Deflector Dish section — four effect rows plus a Stop row while a sustained one runs. The only file in that feature that may import `spawn-picker.js` |
| [scripts/deflector-vfx.js](scripts/deflector-vfx.js) | The four deflector renderers, the per-token instance registry and the `deflectorVfx` broadcast. Imports only `ship-vfx-anchors`, `starfield-common`, `bolt-glow-vfx` and `beam-shader` |
| [scripts/changeling-whip-vfx.js](scripts/changeling-whip-vfx.js) | Changeling melee: a polished bronze tentacle that lashes from attacker to defender. One strip mesh rebuilt per frame from a computed centreline, shaded as liquid metal by a fragment shader (each vertex carries the strip's world perpendicular, `aPerp`, so the light stays fixed on screen however it curls), with a Graphics fallback. Melee subtype `changeling`, picked by `isChangelingWhipWeapon` — a melee item named tentacle / pseudopod / changeling, or an unarmed strike / whip / lash on an actor with a Changeling, Founder or Shapeshifter trait. Broadcast as `changelingWhipVfx`. Look checked in [tests/changeling-whip-browser.html](tests/changeling-whip-browser.html) (`?t=ms` freezes a frame, `?fallback` forces the Graphics path) |
| [scripts/q-vfx.js](scripts/q-vfx.js) | Q's white screen flash and the composed snap sequences |
| [scripts/spawn-picker.js](scripts/spawn-picker.js) | Shared canvas pickers, `pickSpawnCentres`, PIXI shims, `centreToTopLeft` |
| [scripts/spawn-queue.js](scripts/spawn-queue.js) | The drag-actors-in queue widget shared by the LCARS tabs |
| [scripts/spawn-buffer.js](scripts/spawn-buffer.js) | Hold/restore group buffer, keyed by setting |
| [scripts/spawn-regions.js](scripts/spawn-regions.js) | Region spawn destinations — pad-marker discovery/order, grid fill, `parseLocation`, `buildLocationOptions`, and the shared region geometry (`regionPolygons`, `regionBounds`, `regionCentre`, `regionContainsPoint`). **Geometry comes off the RegionDocument, never the placeable** — `Region#polygons` and `Region#testPoint` are deprecated since v13 and log on every call. `regionBounds` is the exception: `Region#bounds` is not deprecated and gives the *animated* bounds, which is what canvas drawing wants |
| [scripts/region-pad-config.js](scripts/region-pad-config.js) | Injects the spawn-marker checkbox + Pad Group field into Region Config |
| [styles/region-logic-editor.css](styles/region-logic-editor.css) | Shape for the Region Logic flow editor; node sizes come from the model's constants as custom properties |
| [scripts/forcefield-vfx.js](scripts/forcefield-vfx.js) | Forcefield doors — per-wall shader quads in `canvas.primary`, the door-state ramp, sounds, the contact flare. Rules in `forcefield-data.js` (a leaf), GLSL in `forcefield-shader.js`, the Wall Config fieldset in `forcefield-config.js` |
| [scripts/region-spline-tool.js](scripts/region-spline-tool.js) | The Regions-toolbar **Curve** tool — the scene-control descriptor, the two `RegionLayer` patches, the control-point stamp, and the Region Config rebuild panel |
| [scripts/spline-geometry.js](scripts/spline-geometry.js) | Closed centripetal Catmull-Rom over flat `[x,y,…]` arrays — adaptive sampling, the tangent overshoot clamp, and the centroid-tolerant outline match. A leaf with **no imports** |
| [scripts/scene-warp.js](scripts/scene-warp.js) | Scene Warp state — the scene flag, phase ramp, course/rotation conversions, the ship test. A leaf with **no imports**, so the firing path can consult it without a cycle |
| [scripts/scene-warp-vfx.js](scripts/scene-warp-vfx.js) | The top-down parallax streak field — nested masked/rotated containers, depth bands, the over-tokens band |
| [scripts/scene-warp-panel.js](scripts/scene-warp-panel.js) | Floating GM-only LCARS panel driving engage/drop out, warp factor, course, the two rules switches and the look |
| [scripts/starfield-common.js](scripts/starfield-common.js) | Star and environment *material* shared by both renderers — streak/radial/cloud/storm-cloud/wisp/rock/mote/grain/scanline textures, fBm noise, lightning geometry, palette construction, colour maths, PIXI v7/v8 shims. Knows nothing about either camera |
| [scripts/viewscreen-presets.js](scripts/viewscreen-presets.js) | The GM's saved look presets — one world setting, filed per environment, one markable default each. `resolveEnvironmentLook` is what picking an environment should write. Imports only the environment registry |
| [scripts/viewscreen-environments.js](scripts/viewscreen-environments.js) | The travel environment registry — four volumes (warp, nebula, ion storm, asteroid), four tunnels (transwarp conduit, slipstream, wormhole, subspace vortex) and signal loss. A leaf with **no imports**, so the panels and `scene-warp.js` can read it; textures named by string key, every particle number a multiplier |
| [scripts/warp-viewscreen-behavior.js](scripts/warp-viewscreen-behavior.js) | The `sta2e-toolkit.warpViewscreen` RegionBehaviorType — schema, phase writes, environment-resolved sounds, the vanishing-point picker, and the backdrop-image library `<select>` injected over `activeImage` |
| [scripts/warp-viewscreen-vfx.js](scripts/warp-viewscreen-vfx.js) | The masked star-streak renderer — projection, star pool, ramp, bloom, teardown, and the backdrop-image sprite. Its texture cache is shared and caches negatives; video is deliberately uncached and owned per instance |
| [scripts/warp-viewscreen-panel.js](scripts/warp-viewscreen-panel.js) | Floating GM-only LCARS panel driving enter/exit warp, warp factor, aim, look, and the backdrop-image library. Two independently scrolling columns — flight and look on the left, the image on the right. `_apply` mirrors the *framing* fields back into the active entry in the same update, which is why there is no Save button; `src` is excluded and changing it detaches |
| [scripts/warp-stretch-vfx.js](scripts/warp-stretch-vfx.js) | The hull smear at both ends of a warp jump — the only place the module deforms a token sprite. Owns the `Token#_refreshSize` / `#_refreshMesh` patch that keeps it applied |
| [scripts/warp-calc.js](scripts/warp-calc.js) | Warp travel calculator dialog |
| [scripts/warp-effect-styles.js](scripts/warp-effect-styles.js) | Warp flash style registry (clip, scale, peak, corridor) + the trait and faction gates. `standard`, `temporalRift`, `cardassianTemporalRift`; the rifts are timeships only. Styles sharing a `family` are faction variants: a variant with a `faction` key replaces the family's generic one for ships of that faction, substituted by `resolveFactionVariantId` on the initiating client so the resolved id is what travels the socket. Must not import `ship-vfx-anchors.js` — that would close an import cycle; faction detection is imported from `actor-faction.js` instead |
| [scripts/alert-hud.js](scripts/alert-hud.js) | Alert status HUD overlay |
| [scripts/toolkit-widget.js](scripts/toolkit-widget.js) | Floating toolbar widget |
| [scripts/hud-position.js](scripts/hud-position.js) | Viewport clamping shared by every draggable HUD panel — keeps a dragged/restored header on screen |
| [scripts/assist-pending.js](scripts/assist-pending.js) | Sole owner of the `assistPending` token flag (declared Assist / Direct). Writes self-route: direct when the user can update the token, otherwise a socket request the GM executes |
| [scripts/wildcard-namer.js](scripts/wildcard-namer.js) | Auto-names wildcard tokens from rollable tables |
| [scripts/elevation-ruler.js](scripts/elevation-ruler.js) | Patches FoundryVTT ruler for 3D elevation |
| [scripts/star-system-scene.js](scripts/star-system-scene.js) | Builds a scene map from a Star System actor (tiles, orbit rings, per-orbit zones, hover tooltips), the five planet layouts, and the ring Regions |
| [templates/star-system-sheet.hbs](templates/star-system-sheet.hbs) | The star system sheet. Only the field `name`s, the `data-ss-*` hooks, `data-edit="img"` and the `.sta2e-ss-tabs` strip are read by code; the rest is layout. Stars, worlds and moons are `<details data-ss-card>` cards: the sheet keeps the open ones in `_ssOpenCards` across re-renders, a body with no name yet starts open, and the action buttons in a card's title row rely on `_handleAction`'s `preventDefault` not to toggle it. Refresh Portrait, Refresh Star Art and Force Habitable live in the header's More menu |
| [scripts/planet-bake.js](scripts/planet-bake.js) | Bakes a planet recipe into cube-map layers through the CPU renderer's own sampler — the probes, the shadow layer, the worker pool, progressive and cancellable bakes. Pure JS, runs in [planet-bake-worker.js](scripts/planet-bake-worker.js) |
| [scripts/planet-recipe-form.js](scripts/planet-recipe-form.js) | The procedural planet controls of Planet Studio — markup, reader and wiring. No Foundry globals |
| [scripts/planet-plant-life.js](scripts/planet-plant-life.js) | Plant colour per host star class, and which star a body orbits. A leaf |
| [scripts/planet-paint.js](scripts/planet-paint.js) | Painted planet layers — encoding, sampling, brush dabs. A leaf |
| [scripts/planet-pack.js](scripts/planet-pack.js) | The planet pack file format: `makePlanetPack` / `parsePlanetPack`. A leaf |
| [scripts/planet-studio.js](scripts/planet-studio.js) | Planet Studio — `mountPlanetStudio(host, source)`, the whole studio for a pack or a star system. No Foundry globals |
| [scripts/planet-studio-app.js](scripts/planet-studio-app.js) | The Planet Studio Foundry window, `openPlanetStudio({actor, focusId})`, and Apply for a system's bodies |
| [styles/planet-studio.css](styles/planet-studio.css) | Planet Studio, scoped under `.sta2e-planet-studio` |
| [scripts/planet-gl.js](scripts/planet-gl.js) | Lights and draws a bake in WebGL, repeating the CPU renderer's lighting, rings and view geometry; `planetGpuFaceSize` decides which renders it may take |
| [scripts/ring-dust-wake-vfx.js](scripts/ring-dust-wake-vfx.js) | The dust a ship kicks up flying through a planetary ring Region. Local on every client, no socket |
| [scripts/actor-faction.js](scripts/actor-faction.js) | `resolveActorFactionKey` — guesses a ship's faction by regex over its name and traits. A leaf module with no imports, so gating code can use it without cycles; re-exported from `ship-vfx-anchors.js`, which is where every caller has always found it |
| [scripts/scene-flags.js](scripts/scene-flags.js) | Scene flag helpers |
| [scripts/region-terrain.js](scripts/region-terrain.js) | Region Terrain query layer — features per scene, crossings and movement cost, Region hazard views, shroud potency, hidden-vessel and concealment tests |
| [scripts/region-terrain-behaviors.js](scripts/region-terrain-behaviors.js) | The Difficult Terrain / Hazard / Sensor Shroud RegionBehaviorTypes and their cache + visibility hooks |
| [scripts/gear-damage.js](scripts/gear-damage.js) | One out-of-action state (item flag `gearDamaged`) for character weapons ("Broken": refused in combat; an **energy weapon** — `isEnergyWeapon`, by name: phaser, disruptor, phase, plasma… — may instead be "Burnt out" and recharged, the item flag `gearDamageMode`, which is flavour only and is kept after the repair so the wording stays right), armour and gear ("Damaged": no Protection) and personal forcefields ("Burnt out"; the old `forcefieldBurntOut` flag is still read and cleared on repair). A leaf with **no imports**. Every attack entry point calls `assertWeaponUsable` — the Combat HUD weapon row (which also covers the LCARS ring, since `triggerRingWeapon` clicks that row) and `triggerHudHitMiss`; `_getTargetProtection` skips any damaged item. Ship weapons are out of scope (they have breaches). Covered by [tests/gear-damage.mjs](tests/gear-damage.mjs) |
| [scripts/complication-card.js](scripts/complication-card.js) | The working **COMPLICATIONS** card — complications settled in chat by any GM instead of in a prompt on one client (tables with several GMs). `CombatHUD._resolveComplicationDamagePenalty` (ground and ship attacks that hit) no longer prompts: it calls `requestComplicationResolution`, which posts the card and returns a promise the confirming client **awaits**, so the damage card is built only after a GM clicks Done — callers did not change. Per complication: reduce Severity/damage (anything unassigned), 2-Threat buy-off (NPC attacker), weapon malfunction / power-cell burnout (character weapon), or break other gear (potency = complications spent). State is the message flag `complicationCard`; every click is a message update, Done applies it all once, claiming the card first (`finishing`) so two GMs cannot both pay. The waiting client resolves off its own `updateChatMessage`, which is why the card is whispered to every GM **and** that user; deleting the card unsettled counts every complication against the damage. With nothing to choose (a PC with no gear to break, a player ship) no card is posted. The task kind (`postTaskComplicationCard`) waits on nothing and only breaks gear. The Break Gear dialog and the old buy-off / malfunction prompts are gone |
| [scripts/gear-damage-ui.js](scripts/gear-damage-ui.js) | The controls: the break/repair key on each row of the toolkit arrowhead's **Gear** section ([gear-hud.js](scripts/gear-hud.js): Wear toggles plus break/repair, character weapons included — GM-only; players wear their own from the sheet), the repair key the sheet shows on a damaged row, `toggleGearDamage` (writes the flag and posts the chat card), and the task-kind working COMPLICATIONS card (complication-card.js) the active GM posts when a Working Results card is confirmed with complications — any task, or a weapon attack that MISSED (a hit settles them on its own attack card first; a missed pulse grenade gets its misfire card instead) — (`updateChatMessage` on `flags.rollData.confirmed` — **not** the bare `flags.confirmed`, which the confirm handler writes first, before the result exists, and then leaves unchanged; once per roll via `gearComplicationCardPosted`) — its Break Gear key counts complications spent and closes the card when none are left; the task card itself is not touched. A character-weapon attack's complications may also make the weapon malfunction or burn out (one complication, on the working COMPLICATIONS card). **Repairing from the sheet is a request, not a repair**: the key posts a REPAIR REQUEST card whispered to the active GM, whose render-time controls settle it — repair with no roll, **Leave Broken** (close the request, item still out of action), spend a set Threat (NPC: charged at once) or Momentum (player character, `hasPlayerOwner`: the GM's price becomes an **offer** on the card — `gearRepairRequest.offer` — that an owner of the character Accepts or Declines — a decline hands the card back to the GM's controls with a note rather than closing it; the answer relays to the active GM over `gearRepairOfferReply`, who spends the pool and repairs, and a pool too low drops the offer so the GM can choose again), or require a roll, which posts a Task Maker request card carrying `taskData.gearRepair`; its `taskCallback` (`completeGearRepairFromTask`) repairs on a pass, relaying to the active GM (socket `gearRepairComplete`) to settle the card. That callback lives only on the client that opened the roller, so the roller must confirm their own roll. The Gear section of the toolkit HUD stays an instant GM toggle **A damaged item carries a negative trait** ("Phaser Type-2 (Broken)"): a toolkit trait with a Difficulty effect scaling with its potency, kept on the owner by the active GM alone (`registerGearDamageTraits`, off `updateItem` — so any route that breaks something gets one without trait permissions). Potency lives on the item (`gearDamagePotency`, 1–5): 1 to start, breaking it from the COMPLICATIONS card spends one complication per point; against a player character the + key raises it at 2 Threat a step (`POTENCY_THREAT_COST`); the Gear section's + key adds 1 (2 Threat on a PC). The trait is found again by its `gearTraitFor` flag; editing its quantity on the sheet copies back to the item, repairing deletes it, and its potency is the repair card's starting Difficulty **Pulse grenades** (`isPulseGrenade`, by name) are a supply: `grenadeCount` (item flag, 3 until first thrown) drops by one per throw — in the roller-confirm ground path and in `_resolveWeapon`'s ground branch — and `assertWeaponUsable` refuses one at 0; the Gear section has −/+ keys and the sheet a ×N badge. A **missed** throw that rolled a complication posts a GM-only GRENADE MISFIRE card: it can go off on the thrower or on the GM's single target via `CombatHUD.triggerGrenadeMisfire`, which calls `_resolveWeapon(true, { targets, misfire: true })` — the ordinary damage card, Area spill and injury decisions, but no second Major Action and no second grenade. While that card is offered the roll's **miss animation is held back** (`misfireOffered` in the roller path) — otherwise the blast showed at the original target and again where it misfired; No Misfire plays the held miss from the card's `missTargetIds` |
| [scripts/personal-shield-vfx.js](scripts/personal-shield-vfx.js) | A worn personal forcefield (item names in the world setting `personalShieldItems`). No standing bubble: a bloom when Wear goes on, a collapse when it goes off or the item is deleted, the full ship shield impact (`playShieldImpactVFX`: bubble cap plus tinted JB2A flash, same world toggles) when a ground weapon hits the wearer, and a particle explosion of its own (`_burst`: flash; a shock front baked as a ragged hard-edged ring with a soft wake, plus a trailing wave and haze; streak sparks; embers) when the wearer gains Stun/Dying/Dead or the field is sacrificed (or a core dead/unconscious status). Raise, collapse and break are played by every client from its own document hook, so nothing is broadcast; the hit's bubble broadcasts itself and Sequencer routes its flash, and it and is fired from `_playGroundAttackAnimation` / `_playGroundAreaConeAnimation`. Condition changes are diffed against a per-client last-seen map, since `preUpdateToken` only runs on the updating client. **Rules:** a working field (worn, not burnt out) may be **sacrificed** from the injury decision card against a Deadly injury — the injury is taken as a Stun injury of the same potency and the item gets the `forcefieldBurntOut` flag, which `_getTargetProtection` skips and every effect here ignores; a minor NPC with a working field gets the decision card instead of a straight injury. The sheet shows a battery icon on a burnt-out field, and clicking it recharges. **A hit on a working field stops ON it**: every ground renderer (native phaser, native energy except the pulse shockwave, and the Sequencer beam / bolt / JB2A bolt in weapon-configs.js) ends the shot at `personalShieldStopPoint`, and `playPersonalShieldHits` puts the flash there. The depth is a fixed `PERSONAL_CAP_T` rather than a per-shot roll because the renderer and the flash are separate calls with no payload between them — make it random and the beam and flash part company |
| [scripts/hull-damage-field.js](scripts/hull-damage-field.js) | Painted hull damage maths — hit brushes, the damage field, the threshold composite, heat. A leaf with **no imports** |
| [scripts/hull-sections.js](scripts/hull-sections.js) | Hull shape analysis for painted damage — exact distance field, local thickness, sections cut at thickness jumps and classed disc / long / block. A leaf with **no imports** |
| [scripts/hull-damage-paint.js](scripts/hull-damage-paint.js) | Painted hull damage renderer — reads the art's alpha, builds the base and glow textures, embers and their ticker, sizes the layer onto the art |
| [scripts/cloak-hit-vfx.js](scripts/cloak-hit-vfx.js) | The shimmer a cloaked ship shows when hit — local playback and the `cloakHitShimmerVfx` broadcast |
| [scripts/sensor-contacts.js](scripts/sensor-contacts.js) | Reveal and Sensor Sweep resolution (active GM side) and the SENSOR CONTACT markers |
| [scripts/gm-authority.js](scripts/gm-authority.js) | Active GM designation — `isActiveGM`, `getActiveGM`, `activeGmWhisperIds`. A leaf with **no imports** |
| [scripts/vfx-diagnostics.js](scripts/vfx-diagnostics.js) | Why a broadcast effect was not drawn on this client — `vfxDrop` reason slugs, per-action counters, the `vfxDebugLogging` memo. A leaf with **no imports**, since every drop site is inside a per-frame renderer |

## Key Conventions

- **Socket pattern:** `game.socket.emit("module.sta2e-toolkit", { action, ...payload })`. Players cannot directly call GM-privileged Foundry API; they emit a socket event instead. Nearly every action is handled in `main.js`'s listener, but it is **not the only one** — [destructible-objects.js](scripts/destructible-objects.js) registers a second on the same channel for `destructibleVfx` / `destructibleReply` / `destructibleRequest`.

  **The subscription is made in `init`, and must stay there.** `game.socket.on` is called at the top of the `init` hook and forwards to `_toolkitSocketHandler`, which is not built until partway through `ready`; anything arriving in between is queued by `_dispatchToolkitSocket` and replayed by `_drainPendingSocketMsgs`. It used to be a single `game.socket.on(…, _toolkitSocketHandler)` on the last line of `ready` — ~1160 lines in, past twelve constructors and the whole chat-card wiring, with no try/catch. **Anything that threw before it left that client permanently unsubscribed**: it drew its own effects and emitted normally, but silently received no broadcast VFX for the rest of the session, with nothing in the console connecting the two. Moving a throwing statement above the subscription reintroduces exactly that bug. A `_toolkitReadyCompleted` watchdog reports a `ready` that threw or hung, since the rest of the hook still matters.

- **Broadcast VFX diagnostics.** Every receive-side bail — scene mismatch, `!canvas.ready`, non-finite points, a token not on this client's canvas, `!window.Sequence` — calls `vfxDrop(action, reason, detail)` from [vfx-diagnostics.js](scripts/vfx-diagnostics.js) (a **leaf with no imports**; the drop sites are inside per-frame renderers). Reasons are short stable slugs so a support conversation can ask for one string. Console output is behind the client setting `vfxDebugLogging`; the counters are always kept. `game.sta2eToolkit.diagnoseVfx()` pings every client and whispers a report — **a user who does not answer at all is the headline result**, because that is the unsubscribed-client failure above.

- **A broadcast effect's `sceneId` is the SOURCE TOKEN'S scene, not the sender's viewed scene.** `canvas?.scene?.id` is only a fallback. A hit is drawn and broadcast from the *GM's* client, so a GM parked on another scene stamped that scene's id and every correctly-parked observer discarded the shot on the receiver's scene guard. Receivers still compare against their own viewed scene, which is correct.
- **`canvasReady` is fired with `Hooks.call`, which stops at the first listener that returns `false`.** Never hand it a function by name that can return a value — wrap it (`() => { fn(); }`). `syncCoolantLeak` returns `false` whenever no leak is running and was registered by name, so on every scene change each `canvasReady` listener after it (forcefields, sensor contacts, shield idle VFX…) silently never ran.
- **Chat cards** are built as inline HTML strings (no Handlebars templates for dynamic cards) to allow per-era LCARS styling.
- **Settings** are registered in [scripts/settings.js](scripts/settings.js); scope is `"world"` for GM-visible and `"client"` for per-user.
- **Flags namespace** is always `"sta2e-toolkit"`.
- **Bundled art is WebP.** Convert any generated or added image to WebP before referencing it (sharp: `webp({quality: 90, alphaQuality: 100, effort: 6})` keeps alpha exact) and do not commit the PNG. The release zip had reached 282 MB and would not update on The Forge; v1.26.2 converted the interior art (76 → 11 MB). Development-only files — studies, drafts, review reports, generation prompts — go under a path `.gitattributes` marks `export-ignore`, so `git archive` keeps them out of the zip. The deck prefab pieces in `assets/interiors/prefabs/starfleet-tng/` and `floor-room-carpet.png` stay PNG on purpose: their manifests, build tools and tests pin each file by SHA-256, so converting them means rebuilding that chain. A bundled path that changes format needs a remap for anything saved with the old name (`currentBundledPath` in [interior-assets.js](scripts/interior-assets.js)).
