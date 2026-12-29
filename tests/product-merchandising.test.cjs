const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PRODUCTS,merchandising,merchandiseProduct}=require('../lib/product-merchandising.cjs');
const {APPROVED_PRODUCT_IDS,getDisplayProductName}=require('../lib/commerce-policy.cjs');
const {loadProduct,curateProduct,metaRows}=require('../lib/catalog.cjs');
const {resolveCart}=require('../lib/commerce.cjs');
const {googleRows,openaiRows,productJsonLd}=require('../lib/discovery.cjs');
test('one-size hats do not repeat the product name as their variant label',()=>{
  const {variantLabel}=require('../lib/commerce-policy.cjs');
  for(const id of [428851907,428980566]){
    const name=PRODUCTS[id].name, variant={id:42,name,size:'One size',color:'Black',price:'30.00'};
    const p=merchandiseProduct({id,name,variants:[variant]});
    assert.equal(p.variants[0].name,'Black / One size');
    assert.equal(variantLabel({name},variant),'Black / One size');
    assert.equal(p.variants[0].id,42);
    assert.equal(p.variants[0].price,'30.00');
    assert.equal(variant.name,name);
  }
});
test('39 current designs, nineteen premium and four classic tees, nine hoodies and one crewneck',()=>{
  assert.deepEqual(Object.keys(PRODUCTS).map(Number).sort(),[...APPROVED_PRODUCT_IDS].sort());
  assert.equal(APPROVED_PRODUCT_IDS.size,39);
  assert.equal(Object.values(PRODUCTS).filter(p=>p.garment==='5000').length,4);
  assert.equal(Object.values(PRODUCTS).filter(p=>p.garment==='MC1082').length,19);
  assert.equal(Object.values(PRODUCTS).filter(p=>['M2580','18600'].includes(p.garment)).length,9);
  assert.equal(Object.values(PRODUCTS).filter(p=>p.garment==='562MR').length,1);
  assert.equal(merchandising(428983169).quality.model,'Cotton Heritage M2580');
  for(const id of [428821578,475168585]) assert.equal(merchandising(id).quality.model,'Gildan 18600 Heavy Blend');
  for(const p of Object.values(PRODUCTS).filter(p=>p.garment==='MC1082')) {
    assert.doesNotMatch(p.name,/Hoodie/);
  }
  assert.doesNotMatch(merchandising(429821634).quality.copy,/heavyweight|shrink|durab/i);
});
test('presentation keeps all variant IDs and authoritative offers and titles agree across channels',()=>{
  for(const id of APPROVED_PRODUCT_IDS){
    const color=id===473808622?'White':'Black';
    const p=curateProduct({sync_product:{id,name:'Provider name',is_ignored:false,thumbnail_url:'https://example.com/mockup.jpg'},sync_variants:[{
      id:id===511060909?5730065143:id+100,sync_product_id:id,name:'Provider name / '+color+' / S',size:'S',color,synced:true,
      is_ignored:false,availability_status:'active',currency:'USD',retail_price:'30.00'}]},id);
    const before=JSON.stringify(p.variants),name=getDisplayProductName({id});
    assert.equal(p.name,name);
    assert.doesNotMatch(p.description,/printful/i);
    const title=name+' - '+color+' / S';
    assert.equal(metaRows([p],'https://www.localjagoff.com')[0].title,title);
    assert.equal(googleRows([p])[0].title,title);
    assert.equal(openaiRows([p])[0].title,title);
    assert.equal(productJsonLd(p).hasVariant[0].name,title);
    assert.equal(JSON.stringify(merchandiseProduct(p).variants),before);
  }
});
test('both deleted products fail before any provider request for new offers or checkout',async()=>{
  for(const id of [430697388,430925200]){
    assert.equal(merchandising(id),null);
    assert.equal(await loadProduct(id,{fetchImpl:()=>assert.fail('no provider')}),null);
    await assert.rejects(resolveCart([{id,variant_id:123,quantity:1}],{
      apiKey:'fixture',fetchImpl:()=>assert.fail('no provider')}),/unavailable/);
  }
});
