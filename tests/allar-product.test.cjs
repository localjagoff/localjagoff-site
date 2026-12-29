const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {curateProduct}=require('../lib/catalog.cjs');
const snap=require('../lib/catalog-snapshot.cjs');
const {shippingQuote}=require('../lib/shipping-policy.cjs');
const {resolveCart}=require('../lib/commerce.cjs');
const id=513716664, title='Allar Power T-Shirt';
const record={sync_product:{id,name:title,is_ignored:false},sync_variants:['S','M','L','XL','2XL','3XL','4XL','5XL'].map((size,i)=>({
 id:8800000001+i,name:title+' / '+size,color:'Black',size,is_ignored:false,synced:true,sync_product_id:id,availability_status:'active',currency:'USD',retail_price:[25,25,25,25,27,29,31,33][i].toFixed(2)
}))};
const item=curateProduct(record,id);
test('Allar Power shirt, eight size-specific offers and four original views',async()=>{
 assert.equal(item.name,title);assert.equal(item.category,'tees');assert.equal(item.images.length,4);
 assert.equal(item.variants.length,8);assert.match(item.description,/No. 16/);
 for (const v of item.variants){
  const resolved=await resolveCart([{id,variant_id:v.id,quantity:1}],{apiKey:'fixture',fetchImpl:async(url,opts)=>{
    assert.equal(opts.method,'GET');assert.equal(url,'https://api.printful.com/sync/products/513716664?store_id=18032822');
    return Response.json({result:record});
  }});
  assert.equal(resolved[0].unit_amount,v.unit_amount);assert.equal(shippingQuote(resolved,v.unit_amount).amount,495);
 }
 for(const patch of [{color:'White'},{size:'XS'},{sync_product_id:511060909},{id:-1},{is_ignored:true},{availability_status:'discontinued'},{synced:false}]){
   assert.equal(curateProduct({...record,sync_variants:[{...record.sync_variants[0],...patch}]},id),null)
 }
});
const idsAdded=[513733610,513735458];
test('a fresh 37-item catalog gains both new live tees without changing existing products, freshness, or allowing duplicate writers',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(snap.SCHEMA);
  const prior=JSON.parse(snap.PREVIOUS_POLICY).map(n=>({...item,id:n}));
  const env={VERCEL_ENV:'production',PUBLIC_CATALOG_DB:{prepare:sql=>({bind:(...args)=>({all:()=>({results:db.prepare(sql).all(Object.fromEntries(args.map((x,i)=>[i+1,x])))})})})},CATALOG_SNAPSHOT_ENABLED:'true'};
  const store=snap.createSnapshotStore(env);
  const stamp=new Date(Date.now()-300000).toISOString();
  db.prepare('INSERT INTO public_catalog_snapshot(id,policy,published,published_source_at) VALUES(1,?,?,?)').run(snap.PREVIOUS_POLICY,JSON.stringify(prior),stamp);
  assert.equal((await store.published()).length,37);
  const additions=idsAdded.map(n=>({...item,id:n}));
  const missing=await snap.refreshStep(env,{store,readProduct:async n=>n===idsAdded[0]?additions[0]:null});
  assert.equal(missing.outcome,'catalog_products_pending');
  assert.deepEqual(await store.published(),prior);
  let count=0;
  const result=await snap.refreshStep(env,{store,readProduct:async n=>{assert.equal(n,idsAdded[count]);return additions[count++]}});
  assert.equal(result.outcome,'catalog_cycle_reset');assert.equal(count,2);
  assert.equal(await store.reset(0,additions),false);
  assert.equal((await store.read()).published_source_at,stamp);
  assert.deepEqual(await store.published(),[...prior,...additions]);
  assert.equal((await snap.readProductSnapshot(env,id)).id,id);
 }finally{db.close()}
});
module.exports={record};
test('previous policy is exactly the current catalog without the two new McCarthy shirts, with bounded atomic recovery when missing',async()=>{
 assert.deepEqual(JSON.parse(snap.PREVIOUS_POLICY),snap.IDS.filter(n=>!idsAdded.includes(n)));
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(snap.SCHEMA);
  const env={VERCEL_ENV:'production',PUBLIC_CATALOG_DB:{prepare:sql=>({bind:(...args)=>({all:()=>({results:db.prepare(sql).all(Object.fromEntries(args.map((x,i)=>[i+1,x])))})})})},CATALOG_SNAPSHOT_ENABLED:'true'};
  const store=snap.createSnapshotStore(env);
  db.prepare('INSERT INTO public_catalog_snapshot(id,policy) VALUES(1,?)').run(snap.PREVIOUS_POLICY);
  const ids=[];
  const step=()=>snap.refreshStep(env,{store,readProduct:async n=>{ids.push(n);return {...item,id:n}}});
  assert.equal((await step()).outcome,'catalog_cycle_reset');
  assert.equal((await step()).outcome,'catalog_product_refreshed');
  assert.equal(ids.length,19);assert.equal(await store.published(),undefined);
  assert.equal((await step()).outcome,'catalog_product_refreshed');
  assert.equal(ids.length,38);assert.equal(await store.published(),undefined);
  assert.equal((await step()).outcome,'catalog_published');
  assert.deepEqual(ids,snap.IDS);assert.deepEqual((await store.published()).map(p=>p.id),snap.IDS);
  await step();assert.equal(ids.length,40);assert.equal((await store.read()).cursor,1);
 }finally{db.close()}
});
