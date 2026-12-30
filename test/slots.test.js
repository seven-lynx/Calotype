// The slot table is the one place an asset's pixel size lives. These tests pin the numbers a person
// checks against the sibling project that vendors the file - Videodyne's 1024x576 banner, skipparr's
// 512 icon and 1200x630 card - the rule that a name is matched as written, and the refusal that names
// every slot instead of printing a default the caller did not ask for.

import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_SLOT, SLOTS, renderSizeOf, slotNames, slotOf } from '../src/slots.js';

function refuses(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'PlanError');
    assert.match(error.message, pattern);
    return true;
  });
}

test('the table holds six slots, each with a unique name and a unique size', () => {
  assert.equal(SLOTS.length, 6);
  assert.equal(new Set(SLOTS.map((slot) => slot.name)).size, 6);
  assert.equal(new Set(SLOTS.map((slot) => `${slot.width}x${slot.height}`)).size, 6);
  for (const slot of SLOTS) {
    assert.ok(Number.isInteger(slot.width) && slot.width > 0, `${slot.name} has a width`);
    assert.ok(Number.isInteger(slot.height) && slot.height > 0, `${slot.name} has a height`);
    assert.equal(typeof slot.note, 'string');
    assert.notEqual(slot.note.trim(), '');
  }
});

test('slotOf answers the pixels by name', () => {
  assert.deepEqual(slotOf('banner'), {
    name: 'banner',
    width: 1024,
    height: 576,
    note: 'Videodyne network banner, 16:9',
    render: { width: 1024, height: 576 },
  });
  assert.deepEqual(slotOf('icon-512'), {
    name: 'icon-512',
    width: 512,
    height: 512,
    note: 'app icon and PWA 512',
    render: { width: 512, height: 512 },
  });
  assert.deepEqual(slotOf('card'), {
    name: 'card',
    width: 1200,
    height: 630,
    note: 'link and social card, 1200x630',
    render: { width: 1200, height: 640 },
  });
  assert.equal(DEFAULT_SLOT, 'emblem');
  assert.deepEqual(slotOf(DEFAULT_SLOT), {
    name: 'emblem',
    width: 1024,
    height: 1024,
    note: 'square emblem, lockup source and 1024 icon',
    render: { width: 1024, height: 1024 },
  });
});

test('every render size is a multiple of 16 and no smaller than the slot it feeds', () => {
  for (const slot of SLOTS) {
    assert.equal(slot.render.width % 16, 0, `${slot.name} renders at a width the latent grid divides`);
    assert.equal(slot.render.height % 16, 0, `${slot.name} renders at a height the latent grid divides`);
    assert.ok(slot.render.width >= slot.width, `${slot.name} renders at least the slot's width`);
    assert.ok(slot.render.height >= slot.height, `${slot.name} renders at least the slot's height`);
    assert.ok(slot.render.width - slot.width < 16, `${slot.name} renders at less than one step over`);
    assert.ok(slot.render.height - slot.height < 16, `${slot.name} renders at less than one step over`);
  }
});

test('renderSizeOf reads the render size, and refuses a name slotOf refuses', () => {
  assert.deepEqual(renderSizeOf('card'), { width: 1200, height: 640 });
  assert.deepEqual(renderSizeOf('banner'), { width: 1024, height: 576 });
  refuses(() => renderSizeOf('feed'), /"feed" is not a slot/);
});

test('an unknown slot is a plan error naming every slot and the default', () => {
  refuses(() => slotOf('badge'), /"badge" is not a slot/);
  refuses(() => slotOf('badge'), /emblem, icon-512, icon-192, tray-32, banner, card/);
  refuses(() => slotOf('badge'), /emblem is the default/);
});

test('a name is matched as written: no case folding, no prefix, no spaces', () => {
  refuses(() => slotOf('Banner'), /is not a slot/);
  refuses(() => slotOf(' banner'), /is not a slot/);
  refuses(() => slotOf('icon'), /is not a slot/);
  refuses(() => slotOf(''), /is not a slot/);
  refuses(() => slotOf(undefined), /is not a slot/);
});

test('slotNames prints the names in table order, for a refusal or a help line', () => {
  assert.equal(slotNames(), 'emblem, icon-512, icon-192, tray-32, banner, card');
});
