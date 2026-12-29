const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isRetiredCustomOrderPath,gone}=require('../lib/retired-custom-order-route.cjs');
const {createLegacyReceiver}=require('../lib/wanted-retired-payments.cjs');
const {createCheckoutHandler}=require('../api/create-checkout-session.js');
const {createApiAdapter}=require('../lib/cloudflare-api-adapter.cjs');
const {deliver}=require('../lib/communications-queue.cjs');
const {runCommunications}=require('../lib/communications-runner.cjs');
const {STORE_ID}=require('../lib/commerce-policy.cjs');

test('retired routes are gone without changing unrelated routes',()=>{
  for(const item of ['/wanted','/wanted/','/wanted/order/id','/admin/wanted','/api/wanted','/images/wanted/image.jpg','/images/%77anted/hero.png']){
    assert.ok(isRetiredCustomOrderPath(item),item);
  }
  for(const item of ['/','/admin/tax','/api/get-products','/724','/cart','/wantedness','/product/475474242']) {
    assert.ok(!isRetiredCustomOrderPath(item),item);
  }
  assert.equal(gone().status,410);
  assert.equal(gone().headers.get('cache-control'),'no-store');
  assert.equal(gone().headers.get('referrer-policy'),'no-referrer');
  for(const path of ['pages/wanted/index.js','pages/wanted/order/[id].js','pages/api/wanted.js','pages/admin/wanted.js','components/WantedFeature.js']){
    assert.equal(fs.existsSync(path),false,path);
  }
  for(const path of ['pages/index.js','components/CatalogPage.js','components/TaxAdmin.js','pages/terms.js']){
    assert.doesNotMatch(fs.readFileSync(path,'utf8'), /\/wanted|WantedFeature|Personalized Wanted products/i,path);
  }
  if(fs.existsSync('public/images/wanted')) assert.deepEqual(fs.readdirSync('public/images/wanted'),[]);
});
test('custom checkout payload returns 410 before even initializing a provider or reading a cart',async()=>{
  const handler=createCheckoutHandler({env:{WANTED_ENABLED:'true'},stripeFactory(){assert.fail('Stripe initialized');},
    fetchImpl(){assert.fail('Supplier called');}});
  for(const value of ['retired-id','',null]){
    const result={headers:{}};
    const res={setHeader(k,v){result.headers[k]=v;},status(code){result.code=code;return this;},json(body){result.body=body;}};
    await handler({method:'POST',body:{wanted_order_id:value,items:[]}},res);
    assert.equal(result.code,410);
    assert.equal(result.headers['Cache-Control'],'no-store');
  }
});
test('native adapter has no custom API and publishes the same 35-product fixture unchanged',async()=>{
  const baseCatalog=Array.from({length:35},(_,i)=>({id:i+1,name:'Fixture '+(i+1)}));
  const env={CATALOG_SNAPSHOT_ENABLED:'true',SITE_URL:'https://preview.example.test'};
  const adapter=createApiAdapter({loadSnapshot:async()=>baseCatalog,loadCatalog:async()=>assert.fail('Unexpected supplier request')});
  assert.equal(await adapter(new Request(env.SITE_URL+'/api/wanted'),env),null);
  const r=await adapter(new Request(env.SITE_URL+'/api/get-products'),env);
  assert.equal(r.status,200);
  const data=await r.json();
  assert.deepEqual(data,baseCatalog);
});
test('old queues hold existing messages without sending; recurring setup and charge jobs cannot run',async()=>{
  const env={VERCEL_ENV:'production',COMMUNICATIONS_ENABLED:'true',CUSTOMER_EMAIL_ENABLED:'true',WANTED_ENABLED:'true'};
  const job={kind:'wanted_reminder_customer',key:'archived-id'};
  const stored=[];
  const result=await deliver({claim:async()=>job,finish:async(...args)=>stored.push(args)},
    {env,send:async()=>assert.fail('Old reminder sent')});
  assert.equal(result.outcome,'retired_custom_order_manual_review');
  assert.deepEqual(stored,[[job,'held',{error:'retired_custom_order_manual_review'}]]);
  const runner=await runCommunications({env,storeFactory:()=>({claimReconciliation:async()=>null}),
    dispatch:async()=>({outcome:'no_due_job'}),wantedFactory:()=>assert.fail('Retired scheduler invoked')});
  assert.deepEqual(runner,{outcome:'no_due_order'});
});
function pending(){
  const state={ status:'approved_payment_pending', nextActionAt:'old-schedule', history:[], proofs:[{version:1}],
    savedPayment:{customer:'cus_fixture'}, approvalIntent:{method:'manual',version:1},
    chargeAttempt:{id:'attempt_fixture',intent:'pi_fixture',version:1},
    policyConsent:{total:5500},quote:{total:5500,taxCalculation:{id:'cal_fixture',engine:'local-jagoff-pa',snapshot:{destination:{state:'PA'}}}}};
  let row={id:'retired_order',state};
  const saves=[];
  const savedAt=Date.parse('2026-12-06T12:00:00Z');
  const receiver=createLegacyReceiver({env:{STRIPE_SECRET_KEY:'sk_test_fixture'},store:{get:async(id)=>id===row.id?row:null,
    save:async(r,s,...extras)=>{assert.equal(extras.length,0);assert.equal(r,row);saves.push(s);row={...r,state:s};return row;}},now:()=>savedAt});
  const intent={id:'pi_fixture',latest_charge:'ch_fixture',currency:'usd',amount:5500,amount_received:5500,
    livemode:false,customer:'cus_fixture',status:'succeeded',metadata:{order_kind:'wanted',store_id:STORE_ID,
      wanted_attempt:'attempt_fixture',wanted_order_id:row.id,proof_version:'1',tax_calculation:'cal_fixture',authorized_total:'5500'}};
  const event={type:'payment_intent.succeeded',livemode:false,data:{object:intent}};
  const stripe={paymentIntents:{retrieve:async id=>{assert.equal(id,intent.id);return intent;}},
    checkout:{sessions:{retrieve:async()=>({mode:'setup'}),create:()=>assert.fail('New session created')},},};
  return {receiver,event,stripe,intent,saves};
}
test('legacy signed-event receiver records existing paid intent once and no new mail or charge',async()=>{
  const f=pending();
  const first=await f.receiver.paid(f.event,f.stripe);
  assert.equal(first.outcome,'wanted_paid_manual_fulfillment_only');
  assert.equal(f.saves.length,1);
  assert.equal(f.saves[0].status,'paid');
  assert.equal(f.saves[0].nextActionAt,null);
  assert.equal(f.saves[0].taxTransaction.id,'sale/pi_fixture');
  assert.equal((await f.receiver.paid(f.event,f.stripe)).outcome,'wanted_duplicate_suppressed');
  assert.equal(f.saves.length,1);
});
test('old setup never saves a card and unsettled intent is held without an automatic retry',async()=>{
  const f=pending();
  const oldSetup={type:'checkout.session.completed',livemode:false,data:{object:{id:'cs_setup',metadata:{order_kind:'wanted'}}}};
  assert.equal((await f.receiver.paid(oldSetup,f.stripe)).skipped,'retired_custom_card_setup');
  assert.equal(f.saves.length,0);
  f.intent.status='requires_action';
  await f.receiver.paid(f.event,f.stripe);
  assert.equal(f.saves[0].manualReview,'retired_custom_payment_not_settled');
  assert.equal(f.saves[0].nextActionAt,null);
  assert.equal(f.saves[0].payment,undefined);
});
