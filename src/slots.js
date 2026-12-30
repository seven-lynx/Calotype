// The slots a project's art lands in: a closed table of names, the exact pixels each file has to be,
// and the sentence a person checks the number against. The six are the sizes the sibling trees already
// carry - Videodyne's 1024x576 network banner, skipparr's 512 app icon, 192 PWA icon, 32 tray and
// 1200x630 card, and the 1024 square an emblem or lockup is drawn at - measured in those trees, not
// guessed here.
//
// A slot is a name, never a width and height at a prompt: a person typing 1024 by 576 by hand is one
// digit from a file that letterboxes in the app that vendors it, and nothing on disk would say so. The
// table is frozen and the names are matched as written, so an alias cannot become a second spelling for
// one file.
//
// Each slot also names the size it renders at, which is the slot's own pixels rounded up to the 16 the
// FLUX latent grid divides. The two differ only for `card`: 1200x630 is the size an open-graph card is
// read at, and no engine draws it, so the render is 1216x640 and the slot is a 1.3% shrink - a picture
// that is never enlarged, which is the whole point of rendering at a preset.

import { PlanError } from './errors.js';

/** The slot a bare `assets` writes: the square a 1024 render already is, so nothing is resampled. */
export const DEFAULT_SLOT = 'emblem';

/**
 * `note` names the consumer and the shape. The order is the order a person thinks in: the source
 * first, then the icon ladder down the tray, then the two wide frames.
 */
export const SLOTS = Object.freeze(
  [
    { name: 'emblem', width: 1024, height: 1024, note: 'square emblem, lockup source and 1024 icon' },
    { name: 'icon-512', width: 512, height: 512, note: 'app icon and PWA 512' },
    { name: 'icon-192', width: 192, height: 192, note: 'PWA 192, and the size a launcher rounds' },
    { name: 'tray-32', width: 32, height: 32, note: 'tray and favicon' },
    { name: 'banner', width: 1024, height: 576, note: 'Videodyne network banner, 16:9' },
    { name: 'card', width: 1200, height: 630, note: 'link and social card, 1200x630' },
  ].map((slot) =>
    Object.freeze({
      ...slot,
      render: Object.freeze({
        width: Math.ceil(slot.width / 16) * 16,
        height: Math.ceil(slot.height / 16) * 16,
      }),
    }),
  ),
);

/** The names in table order, for a refusal that teaches the table and for the help line. */
export function slotNames() {
  return SLOTS.map((slot) => slot.name).join(', ');
}

/**
 * One slot by name. An unknown name is the operator's project - a flag this tool cannot honor - so it
 * is a `PlanError` at exit 3, and the sentence carries the whole table: a refusal that said only "no
 * such slot" would send the reader to the source to find out what there is.
 */
export function slotOf(name) {
  const found = SLOTS.find((slot) => slot.name === name);
  if (found === undefined) {
    throw new PlanError(
      `${JSON.stringify(name ?? null)} is not a slot - the slots are ${slotNames()}, and ${DEFAULT_SLOT} is the default`,
    );
  }
  return found;
}

/**
 * The pixels a render of this slot is drawn at, which is what a template's `render:` preset hands the
 * profile. It reads through `slotOf`, so the refusal and the table are the same sentence either way.
 */
export function renderSizeOf(name) {
  return slotOf(name).render;
}
