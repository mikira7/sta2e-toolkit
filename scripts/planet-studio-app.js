/**
 * sta2e-toolkit | planet-studio-app.js
 * Planet Studio as a Foundry window. With a star system actor it edits that
 * system's stars, worlds and moons and Applies art straight to them (the same
 * save the Procedural Body dialog does); without one it is a free planet pack,
 * kept as a per-browser draft.
 *
 * The studio itself is planet-studio.js, mounted once into the window's
 * content: ApplicationV2 re-renders would otherwise rebuild it and drop the
 * WebGL context and any unapplied work. A standalone HTML page cannot do
 * this job, because Foundry (and The Forge) serve module .html files as
 * text/plain.
 */
import { mountPlanetStudio } from "./planet-studio.js";
import { makePlanetPack, parsePlanetPack } from "./planet-pack.js";
import { hostStarClassFor } from "./planet-plant-life.js";

const MODULE_ID = "sta2e-toolkit";
const DRAFT_KEY = "sta2e-planet-studio-pack";
const open = new Map();

const { ApplicationV2 } = foundry.applications.api;

/** The system's bodies as studio bodies; `ref` finds the record again at Apply time. */
function systemBodies(data) {
  const bodies = [];
  (data.stars ?? []).forEach((star, index) => bodies.push({
    ...star, ref: { kind: "star", index }, name: star.role || star.classification || star.spectralType || `Star ${index + 1}`,
    type: [star.spectralType, star.luminosityType].filter(Boolean).join(" ") || "Star", recipe: star.procedural || {},
  }));
  (data.worlds ?? []).forEach((world, index) => {
    // hostStar: the class of the star it orbits, for plant life that matches it.
    bodies.push({ ...world, ref: { kind: "world", index }, name: world.name || `World ${index + 1}`, type: world.type ?? "", recipe: world.procedural || {}, hostStar: hostStarClassFor(data, world) });
    (world.moonRecords ?? []).forEach((moon, moonIndex) => bodies.push({
      ...moon, ref: { kind: "moon", index, moonIndex }, name: moon.name || `${world.name} moon ${moonIndex + 1}`, type: moon.type ?? "Moon", recipe: moon.procedural || {},
      hostStar: hostStarClassFor(data, moon),
    }));
  });
  return bodies;
}

/** The record a studio body stands for, in freshly read data; checked by id so an edited list cannot misdirect it. */
function findRecord(data, body) {
  const { ref } = body;
  const byRef = ref?.kind === "star" ? data.stars?.[ref.index]
    : ref?.kind === "world" ? data.worlds?.[ref.index]
      : ref?.kind === "moon" ? data.worlds?.[ref.index]?.moonRecords?.[ref.moonIndex] : null;
  if (byRef && String(byRef.id) === body.id) return { record: byRef, kind: ref.kind };
  for (const [i, star] of (data.stars ?? []).entries()) if (String(star.id) === body.id) return { record: star, kind: "star", index: i };
  for (const world of data.worlds ?? []) {
    if (String(world.id) === body.id) return { record: world, kind: "world" };
    for (const moon of world.moonRecords ?? []) if (String(moon.id) === body.id) return { record: moon, kind: "moon" };
  }
  return null;
}

export class PlanetStudioApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["sta2e-planet-studio-window"],
    window: { title: "Planet Studio", icon: "fas fa-globe", resizable: true },
    position: { width: 1240, height: 860 },
  };

  constructor({ actor = null, focusId = null, ...options } = {}) {
    super({ id: `sta2e-planet-studio-${actor?.id ?? "pack"}`, ...options });
    this.actor = actor;
    this.focusId = focusId;
  }

  get title() { return this.actor ? `Planet Studio — ${this.actor.name}` : "Planet Studio"; }

  async _renderHTML() { return null; }

  _replaceHTML(_result, content) {
    if (this._studio) return;
    const host = document.createElement("div");
    content.replaceChildren(host);
    this._studio = mountPlanetStudio(host, this._source());
    if (this.focusId) {
      const index = this._studio.state.bodies.findIndex(b => b.id === this.focusId);
      if (index > 0) this._studio.debug.select(index);
    }
  }

  _source() {
    const randomSeed = () => foundry.utils.randomID(12);
    const confirmDialog = text => foundry.applications.api.DialogV2.confirm({ window: { title: "Planet Studio" }, content: `<p>${text}</p>` });
    if (!this.actor) {
      let bodies = [], name = "Planet pack";
      try {
        const draft = localStorage.getItem(DRAFT_KEY);
        if (draft) ({ name, bodies } = parsePlanetPack(draft));
      } catch { /* no draft, or a broken one */ }
      return {
        mode: "pack", name, bodies, randomSeed, confirm: confirmDialog,
        persist: pack => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(makePlanetPack(pack.bodies, { name: pack.name }))); } catch { /* storage refused */ } },
      };
    }
    const actor = this.actor;
    return {
      mode: "system", name: actor.name, randomSeed, confirm: confirmDialog,
      bodies: this._readBodies(),
      applyBody: body => this._applyBody(body),
    };
  }

  _readBodies() {
    return this._sheetModule ? systemBodies(this._sheetModule.getStarSystemData(this.actor)) : [];
  }

  /** Saves one body's art and recipe onto the actor, as the Procedural Body dialog does. */
  async _applyBody(body) {
    if (!game.user.isGM) throw new Error("Only the GM can generate body artwork.");
    const { getStarSystemData, normalizeStarSystemData, resolveStarSystemPortraitImage, STAR_SYSTEM_FLAG } = this._sheetModule;
    const { saveProceduralPlanetImage } = await import("./planet-generator.js");
    const data = getStarSystemData(this.actor);
    const found = findRecord(data, body);
    if (!found) throw new Error(`${body.name} is no longer in this system.`);
    const art = await saveProceduralPlanetImage(found.record, this.actor.id, body.recipe);
    Object.assign(found.record, art);
    if (found.kind !== "star") found.record.imageLayers = { base: art.image, polarCap: "", cloud: "", ring: "" };
    const normalized = normalizeStarSystemData(data);
    await this.actor.setFlag(MODULE_ID, STAR_SYSTEM_FLAG, normalized);
    if (found.kind === "star") {
      const portrait = await resolveStarSystemPortraitImage(normalized, { actorId: this.actor.id, knownPath: this.actor.img });
      if (portrait) await this.actor.update({ img: portrait, "prototypeToken.texture.src": portrait });
    }
    return art.image;
  }

  async _preFirstRender(context, options) {
    await super._preFirstRender?.(context, options);
    if (this.actor) this._sheetModule = await import("./star-system-sheet.js");
  }

  async close(options = {}) {
    if (!options.force && this._studio?.hasUnapplied()) {
      const leave = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Planet Studio" },
        content: "<p>Some bodies have changes that were not applied. Close the studio and lose them?</p>",
      });
      if (!leave) return this;
    }
    return super.close(options);
  }

  _onClose(options) {
    this._studio?.destroy();
    this._studio = null;
    open.delete(this.id);
    super._onClose?.(options);
  }
}

/**
 * Opens (or brings forward) the studio: for a star system actor its bodies,
 * otherwise the free planet pack. `focusId` selects a body when it opens.
 */
export async function openPlanetStudio({ actor = null, focusId = null } = {}) {
  const id = `sta2e-planet-studio-${actor?.id ?? "pack"}`;
  const existing = open.get(id);
  if (existing?.rendered) {
    const index = focusId && existing._studio ? existing._studio.state.bodies.findIndex(b => b.id === focusId) : -1;
    if (!focusId || index >= 0) {
      if (index >= 0) existing._studio.debug.select(index);
      existing.bringToFront?.();
      return existing;
    }
    // The body was added to the system after the studio opened. Reopen on the
    // current list, unless that would throw away unapplied work.
    if (existing._studio?.hasUnapplied()) {
      ui.notifications.warn("STA2e Toolkit: Planet Studio has unapplied changes. Apply or revert them, then close it to see bodies added since it opened.");
      existing.bringToFront?.();
      return existing;
    }
    await existing.close({ force: true });
  }
  const app = new PlanetStudioApp({ actor, focusId });
  open.set(id, app);
  app.render({ force: true });
  return app;
}
