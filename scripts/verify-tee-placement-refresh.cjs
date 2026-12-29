const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const images = require('../lib/product-images.cjs');
const root = path.join(__dirname, '..');
const output = path.join(root, 'docs/tee-placement-refresh');
const origin = 'https://www.localjagoff.com';
const ids = new Set([473808622, 473834484]);
async function get(route) {
  const response = await fetch(origin + route, {signal: AbortSignal.timeout(30000)});
  assert.equal(response.status, 200, route);
  return response;
}
async function main() {
  const baseline = JSON.parse(await fs.readFile(path.join(output, 'baseline-products.json'), 'utf8'));
  const products = await (await get('/api/get-products')).json();
  assert.equal(products.length, baseline.length);
  assert.deepEqual(products.filter(p => !ids.has(p.id)), baseline.filter(p => !ids.has(p.id)));
  for (const id of ids) {
    const product = products.find(p => p.id === id);
    const previous = baseline.find(p => p.id === id);
    assert.deepEqual(product.images, images[id]);
    assert.equal(product.thumbnail_url, images[id][0]);
    assert.deepEqual({...product, images: previous.images, thumbnail_url: previous.thumbnail_url}, previous);
    const page = await (await get('/product/' + id)).text();
    assert.ok(page.includes('-20261003.jpg'));
    for (const image of product.images) {
      const actual = Buffer.from(await (await get(image)).arrayBuffer());
      assert.deepEqual(actual, await fs.readFile(path.join(root, 'public', image)));
    }
  }
  for (const route of ['/', '/tees', '/review']) await get(route);
  assert.equal((await fetch(origin+'/wanted',{signal:AbortSignal.timeout(15000)})).status,410,'Wanted must stay retired');
  const result = {checked_at: new Date().toISOString(), product_count: products.length,
    variants: products.flatMap(p => p.variants).length, all_other_products_unchanged: true,
    target_prices_variants_descriptions_unchanged: true, all_six_images_byte_verified: true,
    health_routes_passed: true, products: [...ids].map(id => ({id, images: images[id]}))};
  await fs.writeFile(path.join(output, 'verification.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
main().catch(error => {console.error(error); process.exitCode = 1;});
