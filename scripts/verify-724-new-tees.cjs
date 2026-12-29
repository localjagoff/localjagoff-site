const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {inCategory}=require('../lib/storefront.cjs');
const {shippingQuote}=require('../lib/shipping-policy.cjs');
const {metaRows,feedCsv}=require('../lib/catalog.cjs');
const origin='https://www.localjagoff.com';
const ids=[477565314,477543914];
async function main(){
  const get=async route=>{const r=await fetch(origin+route,{signal:AbortSignal.timeout(30000)});assert.equal(r.status,200,route);return r;};
  const before=JSON.parse((await fs.readFile('724-new-tees-baseline-products.json','utf8')).replace(/^\uFEFF/,''));
  const products=await(await get('/api/get-products')).json();
  assert.deepEqual(products.filter(p=>!ids.includes(p.id)),before,'Existing published products changed');
  const added=[];
  for(const [id,name] of [[477565314,'724 Arch Tee'],[477543914,'724 Crest Tee']]){
    const p=products.find(p=>p.id===id);assert.ok(p,name);assert.equal(p.name,name);
    assert.ok(inCategory(p,'724')&&inCategory(p,'tees'));
    assert.deepEqual(p.variants.map(v=>v.size),['S','M','L','XL','2XL','3XL']);
    assert.deepEqual(p.variants.map(v=>v.unit_amount),[3000,3000,3000,3000,3200,3400]);
    assert.ok(p.variants.every(v=>v.color==='Black'&&v.availability==='in stock'));
    assert.ok((await(await get('/product/'+id)).text()).includes(name));
    for(const url of p.images){const r=await fetch(new URL(url,origin),{signal:AbortSignal.timeout(15000)});assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^image\//);await r.body.cancel();}
    assert.equal(shippingQuote([{id,quantity:1}],3000).amount,495);
    added.push({id,name,variants:p.variants.map(v=>({id:v.id,size:v.size,color:v.color,price:v.price})),images:p.images});
  }
  assert.equal(shippingQuote(ids.map(id=>({id,quantity:1})),6000).amount,0);
  const meta=await(await get('/api/meta-catalog')).text();assert.equal(meta,feedCsv(metaRows(products,origin)));
  for(const route of ['/','/724','/tees','/review','/cart'])await get(route);
  assert.equal((await fetch(origin+'/wanted',{signal:AbortSignal.timeout(15000)})).status,410,'Wanted must stay retired');
  const report={checkedAt:new Date().toISOString(),products:products.length,variants:products.flatMap(p=>p.variants).length,
    collection724:products.filter(p=>inCategory(p,'724')).length,existingProductsUnchanged:before.length,
    pricesAndSizesVerified:true,shippingUnchanged:true,added};
  await fs.writeFile(path.join(__dirname,'../docs/724-new-tees/verification.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
