const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const snapshot=require('../lib/catalog-snapshot.cjs');
const {createApiAdapter}=require('../lib/cloudflare-api-adapter.cjs');
const env={CATALOG_SNAPSHOT_ENABLED:'true',PUBLIC_CATALOG_DB:{},COMMERCE_ENV:'preview',
  CLOUDFLARE_WORKER_NAME:'localjagoff-review',SITE_URL:'https://localjagoff-review.localjagoff-site.workers.dev'};
let db,store;
before(async()=>{
  db=new DatabaseSync(':memory:');db.exec(snapshot.SCHEMA);
  store=snapshot.createSnapshotStore(env,{database:{prepare:q=>({bind:(...params)=>({all:async()=>({
    results:db.prepare(q).all(Object.fromEntries(params.map((v,i)=>['?'+(i+1),v])))
  })})})}});
});
after(async()=>db.close());
function product(id){return {id,name:'Fixture '+id,description:'Synthetic product',images:['/images/fixture.jpg'],
  variants:[{id:id===511060909?5730065144:id+100,name:'M',size:'M',color:id===473808622?'White':'Black',price:'30.00',unit_amount:3000,currency:'USD',availability:'in stock'}]};}
async function reset(){await db.exec('DELETE FROM public_catalog_snapshot');await store.initialize();}
async function cycle(readProduct=async id=>product(id)){
  for(let i=0;i<snapshot.IDS.length;i++){if((await snapshot.refreshStep(env,{store,readProduct})).outcome==='catalog_published')return;}assert.fail('incomplete cycle');
}
test('cold recovery reads at most 19 products per step, then one per step; only full cycles publish',async()=>{
  await reset();let calls=0;
  for(let i=0;i<snapshot.IDS.length;i+=19){
    const result=await snapshot.refreshStep(env,{store,readProduct:async id=>{calls++;return product(id);}});
    assert.equal(calls,Math.min(i+19,snapshot.IDS.length));
    assert.equal(result.outcome,calls===snapshot.IDS.length?'catalog_published':'catalog_product_refreshed');
    if(calls<snapshot.IDS.length)await assert.rejects(snapshot.readSnapshot(env,{store}),/unavailable/);
  }
  assert.equal((await snapshot.readSnapshot(env,{store})).length,snapshot.IDS.length);
  assert.equal((await store.read()).cursor,0);
  await snapshot.refreshStep(env,{store,readProduct:async id=>{calls++;return product(id);}});
  assert.equal(calls,snapshot.IDS.length+1);
});
test('revoked Beanie Black variants and images cannot leak from an older valid snapshot',async()=>{
  await reset();await cycle();
  const original=product(473808622);
  original.images=['/images/products/473808622/black-front.jpg','/images/products/473808622/white-front.jpg'];
  original.variants.push({...original.variants[0],id:999991,color:'Black'});
  const published=(await store.read()).published.map(p=>p.id===original.id?original:p);
  db.prepare('UPDATE public_catalog_snapshot SET published=?').run(JSON.stringify(published));
  const all=await snapshot.readSnapshot(env,{store});
  const single=await snapshot.readProductSnapshot(env,473808622,{store});
  assert.deepEqual(single,all.find(p=>p.id===473808622));
  assert.deepEqual(single.variants.map(v=>v.color),['White']);
  assert.ok(single.images.every(image=>image.includes('/white-')));
  assert.ok(!single.description.includes('Black'));
  assert.deepEqual((await store.read()).published,published,'read filtering never rewrites source freshness/data');
});

test('provider failure preserves the previous full snapshot and does not advance',async()=>{
  await reset();await cycle();const before=await store.read();
  await assert.rejects(snapshot.refreshStep(env,{store,readProduct:async()=>{throw Error('fixture outage');}}),/outage/);
  const after=await store.read();assert.equal(after.version,before.version);assert.deepEqual(after.published,before.published);
  await cycle(async id=>id===snapshot.IDS[0]?null:require('../lib/product-merchandising.cjs').merchandiseProduct(product(id)));
  const published=await snapshot.readSnapshot(env,{store});assert.equal(published.length,snapshot.IDS.length-1);
  assert.ok(!published.some(p=>p.id===snapshot.IDS[0]));
});

test('recent additions preserve all existing products until a complete cycle, without extending freshness',async()=>{
  await reset();await cycle();
  const before=await store.read();
  const previousIds=JSON.parse(snapshot.PREVIOUS_POLICY);
  const previous=previousIds.map(product);
  db.prepare('UPDATE public_catalog_snapshot SET policy=?,published=?').run(snapshot.PREVIOUS_POLICY,
    JSON.stringify(previous));
  const migrated=await snapshot.readSnapshot(env,{store});
  assert.equal(migrated.length,previousIds.length);
  assert.ok(!migrated.some(p=>p.id===471744477));
  assert.deepEqual(migrated.map(p=>p.variants),previous.filter(p=>p.id!==429208592).map(p=>p.variants));
  assert.ok(await snapshot.readProductSnapshot(env,475168585,{store}));
  for(const id of [513733610,513735458]) assert.equal(await snapshot.readProductSnapshot(env,id,{store}),null);
  assert.equal(await snapshot.readProductSnapshot(env,429208592,{store}),null);
  assert.equal(await snapshot.readProductSnapshot(env,473808088,{store}),null);
  assert.equal(await snapshot.readProductSnapshot(env,471744477,{store}),null);
  assert.equal(await snapshot.readProductSnapshot(env,430697388,{store}),null);
  const additions=[];
  const update=await snapshot.refreshStep(env,{store,readProduct:async id=>{additions.push(id);return product(id);}});
  assert.equal(update.outcome,'catalog_cycle_reset');
  assert.deepEqual(additions,[513733610,513735458]);
  assert.equal((await store.read()).published_source_at,before.published_source_at);
  assert.equal((await snapshot.readSnapshot(env,{store})).length,snapshot.IDS.length);
  assert.equal((await store.read()).policy,snapshot.POLICY);
  for(let i=0;i<snapshot.IDS.length-1;i++){
    await snapshot.refreshStep(env,{store,readProduct:async id=>product(id)});
    assert.equal((await snapshot.readSnapshot(env,{store})).length,snapshot.IDS.length);
  }
  await snapshot.refreshStep(env,{store,readProduct:async id=>product(id)});
  assert.equal((await snapshot.readSnapshot(env,{store})).length,snapshot.IDS.length);
  db.exec("UPDATE public_catalog_snapshot SET published_source_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-151 minutes')");
  await assert.rejects(snapshot.readSnapshot(env,{store}),/unavailable/);
});

test('compatibility never admits unknown products or a different policy',async()=>{
  await reset();await cycle();const before=await store.read();
  db.prepare('UPDATE public_catalog_snapshot SET policy=?,published=?').run(snapshot.PREVIOUS_POLICY,
    JSON.stringify([...before.published,product(999999)]));
  await assert.rejects(snapshot.readSnapshot(env,{store}),/policy_mismatch/);
  db.prepare('UPDATE public_catalog_snapshot SET policy=?').run(JSON.stringify([...snapshot.IDS,999999]));
  await assert.rejects(snapshot.readSnapshot(env,{store}),/unavailable/);
  await store.reset((await store.read()).version);
  assert.equal((await store.read()).published,null);
});
test('idle initialization does not backdate freshly fetched products or expire before the next cycle',async()=>{
  await reset();
  db.exec("UPDATE public_catalog_snapshot SET cycle_started_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-108 minutes')");
  await cycle();
  const state=await store.read();
  assert.ok(Date.now()-Date.parse(state.published_source_at)<120000);
  assert.equal((await snapshot.readSnapshot(env,{store})).length,snapshot.IDS.length);
  // The start time must remain the oldest actual fetch, not move with every product.
  await snapshot.refreshStep(env,{store,readProduct:async id=>product(id)});
  const first=(await store.read()).cycle_started_at;
  await snapshot.refreshStep(env,{store,readProduct:async id=>product(id)});
  assert.equal((await store.read()).cycle_started_at,first);
});
test('single-product D1 read preserves approval, omission and snapshot expiry without parsing the entire catalog',async()=>{
  await reset();await cycle();const id=snapshot.IDS[0];
  assert.deepEqual(await snapshot.readProductSnapshot(env,id,{store}),require('../lib/product-merchandising.cjs').merchandiseProduct(product(id)));
  assert.equal(await snapshot.readProductSnapshot(env,999999,{store}),null);
  await cycle(async current=>current===id?null:product(current));
  assert.equal(await snapshot.readProductSnapshot(env,id,{store}),null);
  db.exec("UPDATE public_catalog_snapshot SET published_source_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-151 minutes')");
  await assert.rejects(snapshot.readProductSnapshot(env,id,{store}),/unavailable/);
});
test('compare-and-swap rejects a racing or stale refresh and never publishes partial data',async()=>{
  await reset();const state=await store.read();
  assert.equal(await store.advance(state,[product(snapshot.IDS[0])],false),true);
  assert.equal(await store.advance(state,[product(snapshot.IDS[0])],false),false);
  assert.equal((await store.read()).cursor,1);assert.equal(await store.published(),undefined);
});
test('small database clock skew keeps a new cycle; materially future timestamps still reset before provider access',async()=>{
  await reset();const started=Date.parse((await store.read()).cycle_started_at);
  assert.equal((await snapshot.refreshStep(env,{store,now:()=>started-2,readProduct:async id=>product(id)})).outcome,'catalog_product_refreshed');
  const fetched=Date.parse((await store.read()).cycle_started_at);
  assert.equal((await snapshot.refreshStep(env,{store,now:()=>fetched-5001,readProduct:()=>assert.fail('future cycle must not contact provider')})).outcome,'catalog_cycle_reset');
});
test('expired and policy-mismatched snapshots fail closed without a provider fallback',async()=>{
  await reset();await cycle();
  db.exec("UPDATE public_catalog_snapshot SET published_source_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-151 minutes')");
  await assert.rejects(snapshot.readSnapshot(env,{store}),/unavailable/);
  await db.exec("UPDATE public_catalog_snapshot SET policy='outdated'");
  const result=await snapshot.refreshStep(env,{store,readProduct:()=>assert.fail('provider must not run')});
  assert.equal(result.outcome,'catalog_cycle_reset');assert.equal((await store.read()).published,null);
  db.exec("UPDATE public_catalog_snapshot SET cycle_started_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-151 minutes')");
  assert.equal((await snapshot.refreshStep(env,{store,readProduct:()=>assert.fail()})).outcome,'catalog_cycle_reset');
});
test('snapshot API never invokes Printful; expired data returns 503 and preview stays noindex',async()=>{
  const info=console.info;console.info=()=>{};
  try{
    const adapter=createApiAdapter({loadCatalog:()=>assert.fail('no live catalog fallback'),loadSnapshot:async()=>{throw Error('expired');}});
    for(const route of ['/api/get-products','/api/meta-catalog','/feeds/products.tsv','/feeds/openai-products.jsonl','/sitemap.xml']){
      const r=await adapter(new Request(env.SITE_URL+route),env);
      assert.equal(r.status,503,route);assert.match(r.headers.get('x-robots-tag'),/noindex/);
    }
  }finally{console.info=info;}
});
test('disabled or mis-scoped scheduler performs no database or provider work',async()=>{
  for(const bad of [{}, {...env,CATALOG_SNAPSHOT_ENABLED:'false'},{...env,COMMERCE_ENV:'production'},{...env,SITE_URL:'https://wrong.invalid'}]){
    assert.equal((await snapshot.refreshStep(bad,{store:{read:()=>assert.fail()},readProduct:()=>assert.fail()})).outcome,'catalog_snapshot_disabled');
  }
});

test('catalog-only verification cannot queue email and expires before database access',async()=>{
  const review=require('../lib/cloudflare-review-verification.cjs');
  let migrations=0;
  const clock=Date.now();
  const configured={...env,CHECKOUT_PAUSED:'true',CUSTOMER_EMAIL_ENABLED:'false',CRON_SECRET:'x'.repeat(48),
    CLOUDFLARE_REVIEW_VERIFY_UNTIL:'1970-01-01T00:00:00.000Z',
    CLOUDFLARE_CATALOG_VERIFY_UNTIL:new Date(clock+600000).toISOString(),
    PUBLIC_CATALOG_DB:{prepare:text=>({run:async()=>{assert.equal(text,snapshot.SCHEMA);migrations++;}})}};
  const request=body=>new Request(env.SITE_URL+'/api/internal/cloudflare-review-verification',{
    method:'POST',headers:{authorization:'Bearer '+configured.CRON_SECRET},body});
  const opts={now:()=>clock,sqlFactory:()=>assert.fail('Neon must not be contacted'),storeFactory:()=>assert.fail('mail store must not open')};
  assert.equal((await review.request(request('catalog-migrate'),configured,opts)).status,200);
  assert.equal(migrations,1);
  for(const body of ['queue','status','migrate','fixtures','provider-status']){
    assert.equal((await review.request(request(body),configured,opts)).status,404);
  }
  assert.equal((await review.request(request('catalog-migrate'),configured,{...opts,now:()=>clock+600001})).status,404);
  assert.equal(migrations,1);
});
