const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./load-source.cjs');
const { isTetSeason } = createLoader()('components/seasonalTheme.ts');

test('Tet starts at midnight Vietnam time, independent of host timezone', () => {
  assert.equal(isTetSeason(new Date('2026-12-28T16:59:59.999Z')), false);
  assert.equal(isTetSeason(new Date('2026-12-28T17:00:00.000Z')), true);
});
test('Tet returns to normal after mung 10, including already-open pages', () => {
  assert.equal(isTetSeason(new Date('2027-02-15T16:59:59.999Z')), true);
  assert.equal(isTetSeason(new Date('2027-02-15T17:00:00.000Z')), false);
  assert.equal(isTetSeason(new Date('2028-02-01T00:00:00Z')), false);
  assert.equal(isTetSeason(new Date('invalid')), false);
});
