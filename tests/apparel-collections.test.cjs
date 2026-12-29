const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectionForProduct, isApparelCategory, PRODUCTS_BY_COLLECTION, selectedCollection } = require('../lib/apparel-collections.cjs');
const { inCategory } = require('../lib/storefront.cjs');
test('code is scoped to shirts, hoodies and hats, with safe URL fallback', () => {
  for (const category of ['tees', 'hoodies', 'hats']) assert.ok(isApparelCategory(category));
  for (const category of ['sweatshirts', '724', 'stuff']) assert.ok(!isApparelCategory(category));
  for (const part of ['412', '724', 'classic']) assert.equal(selectedCollection(part), part);
  for (const malformed of [['412'], 'CLASSIC', 'x', undefined]) assert.equal(selectedCollection(malformed), 'all');
});
test('approved collection ids are explicit and unique; artwork, not name, decides', () => {
  const ids = Object.values(PRODUCTS_BY_COLLECTION).flat();
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(collectionForProduct({id: 428851608, name: 'Steel City Shield Tee'}), '412');
  assert.equal(collectionForProduct({id: 428980566, name: 'Local Jagoff 412 Trucker Hat'}), 'classic');
  assert.equal(collectionForProduct({id: 123, name: 'Unreviewed 724'}), undefined);
});
test('legacy 724 route, tee category and existing 724 pairing are preserved', () => {
  for (const id of [430964873, 473985115, 477543914, 477565314, 473981186, 473991005]) assert.ok(inCategory({id}, '724'));
  assert.equal(inCategory({id: 428982889}, '724'), false);
  assert.ok(inCategory({id: 430964873,category:'724'}, 'tees'));
  assert.equal(collectionForProduct({id: 475474242}), 'classic');
});
