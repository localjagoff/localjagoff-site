// Explicitly classify the actual artwork by stable public product ID.
// No title/description inference. Unclassified listings stay visible in View all.
const AREA_COLLECTIONS = [
  { key: '412', label: '412', description: 'Pittsburgh area-code designs' },
  { key: '724', label: '724', description: 'Western PA area-code designs' },
  { key: 'classic', label: 'Classic Local Jagoff', description: 'No area code. Same attitude.' },
];

const PRODUCTS_BY_COLLECTION = {
  '412': [
    428851513, 428851608, 428851698, 428982889, 429536493, 429728777,
    471744585, 471744647, 473808622, 473834484,
    428821578, 428983169, 429208592, 473987159, 473987719, 473990688, 475168585,
  ],
  '724': [430964873, 473985115, 477543914, 477565314, 473981186, 473991005],
  classic: [
    429821634, 471744283, 471950476, 473689891, 475474870, 475474242,
    428851907, 428980566, 475453387, 475454664, 475457459, 475461765,
  ],
};
const BY_ID = new Map(Object.entries(PRODUCTS_BY_COLLECTION).flatMap(
  ([key, ids]) => ids.map(id => [id, key])
));
const isApparelCategory = category => ['tees', 'hoodies', 'hats'].includes(category);
const collectionForProduct = product => BY_ID.get(Number(product.id));
const selectedCollection = query => AREA_COLLECTIONS.some(item => item.key === query) ? query : 'all';

module.exports = { AREA_COLLECTIONS, PRODUCTS_BY_COLLECTION, collectionForProduct, isApparelCategory, selectedCollection };
