const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CATEGORIES, DEPARTMENTS, SMALL_GOODS, inCategory, inSmallCategory, sortCatalog, displayName, money } = require('../lib/storefront.cjs');

test('the new drop leads featured order without changing other products or explicit sorting', () => {
  const { FEATURED_PRODUCT_IDS } = require('../lib/storefront.cjs');
  assert.deepEqual(FEATURED_PRODUCT_IDS, [471744647,471744585,471950476,471744283]);
  const ids = [428982889,471744283,428851608,471744647,471950476,471744585,473689891];
  const products = ids.map((id,index) => ({id:String(id),name:String(index),retail_price:String(index+20)}));
  const before = JSON.stringify(products);
  assert.deepEqual(sortCatalog(products,'curated').map(p=>Number(p.id)), [...FEATURED_PRODUCT_IDS,473689891,428982889,428851608]);
  assert.equal(sortCatalog(products,'price-low')[0], products[0]);
  assert.equal(sortCatalog(products,'price-high')[0], products[6]);
  assert.equal(JSON.stringify(products),before);
  assert.deepEqual(sortCatalog(products.filter(p=>!FEATURED_PRODUCT_IDS.includes(Number(p.id))),'curated').map(p=>Number(p.id)),[473689891,428982889,428851608]);
});

test('the T-Shirts category tile uses the Script Tee primary without changing the four-card drop', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const home = fs.readFileSync(path.join(__dirname, '../pages/index.js'), 'utf8').replace(/\r\n/g, '\n');
  const images = require('../lib/product-images.cjs');
  assert.ok(home.includes(`const categoryImages = [\n  '${images[473689891][0]}'`));
  assert.ok(home.includes('Black Pittsburgh Original Script Tee'));
  assert.ok(fs.existsSync(path.join(__dirname, '../public', images[473689891][0])));
});

test('older tees use existing clean original primary images and preserve secondary views', () => {
  const fs = require('node:fs');
  const images = require('../lib/product-images.cjs');
  for (const id of [428851513,428851608,428851698,428982889,429536493,429728777,429821634,430964873]) {
    assert.equal(images[id][0], `/images/google/${id}.jpg`);
    assert.ok(images[id].length > 1);
    for (const image of images[id]) assert.ok(fs.existsSync(require('node:path').join(__dirname,'..','public',image)));
  }
});

test('only stocked departments are promoted while old collection routes remain available', () => {
  assert.deepEqual(DEPARTMENTS.map(item => item.href), ['/tees','/hoodies','/sweatshirts','/hats']);
  const fs = require('node:fs');
  const path = require('node:path');
  for (const file of ['components/Navbar.js', 'components/StoreFooter.js', 'components/CatalogPage.js', 'pages/index.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.match(source, /DEPARTMENTS\.map/);
    assert.doesNotMatch(source, /['"]\/stuff-nat['"]|['"]\/724['"]/);
  }
  assert.deepEqual(CATEGORIES.map(category => category.href), ['/tees','/hoodies','/hats','/sweatshirts','/724','/stuff-nat']);
  assert.deepEqual(SMALL_GOODS, ['Stickers', 'Keychains', 'Magnets']);
});
test('tees include the approved 724 products without inventing small-goods inventory', () => {
  assert.equal(inCategory({category:'724'},'tees'),true);
  for(const category of ['tees','724','hoodies','hats']) assert.equal(inCategory({category},'stuff'),false);
  assert.equal(inCategory({category:'keychains'},'stuff'),true);
  assert.equal(inSmallCategory({category:'other',name:'Local Jagoff keychain'},'Keychains'),true);
  assert.equal(inSmallCategory({category:'other',name:'Local Jagoff keychain'},'Magnets'),false);
});
test('display sorting preserves authoritative objects and prices', () => {
  const products=[{name:'B',retail_price:'35.00'},{name:'A',retail_price:'30.00'}];
  const original=JSON.stringify(products);
  assert.equal(sortCatalog(products,'price-low')[0],products[1]);
  assert.equal(sortCatalog(products,'price-high')[0],products[0]);
  assert.equal(sortCatalog(products,'name')[0],products[1]);
  assert.equal(JSON.stringify(products),original);
  assert.equal(displayName('Local Jagoff Keystone Tee'),'Keystone Tee');
  assert.equal(money('30.00'),'$30');
  assert.equal(money('35.99'),'$35.99');
});
