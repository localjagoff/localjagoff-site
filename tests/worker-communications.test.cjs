const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {Readable}=require('node:stream');
const {PGlite}=require('@electric-sql/pglite');
const {createStore,hash}=require('../lib/communications-store.cjs');
const {createService}=require('../lib/communications-service.cjs');
const {deliver}=require('../lib/communications-queue.cjs');
const {runCommunications}=require('../lib/communications-runner.cjs');
const {createPrintfulNotificationHandler,catalogPreviewIdentity}=require('../lib/printful-notification-handler.cjs');
const {createReviewsHandler}=require('../lib/reviews-handler.cjs');
const {printfulEventIdentity}=require('../lib/customer-lifecycle.cjs');
const {STORE_ID}=require('../lib/commerce-policy.cjs');
const schema=require('../lib/communications-schema.cjs');
const DAY=86400000,reference='LJ'+'c'.repeat(24);
const env={VERCEL_ENV:'production',COMMUNICATIONS_ENABLED:'true',CUSTOMER_EMAIL_ENABLED:'true',
  DATABASE_URL:'fixture',STRIPE_SECRET_KEY:'sk_live_fixture',PRINTFUL_API_KEY:'fixture',
  PRINTFUL_WEBHOOK_SECRET:'b2'.repeat(32),PRINTFUL_WEBHOOK_PUBLIC_KEY:'fixture-public'};
const forbidden=()=>assert.fail('No real network or provider sends permitted');
const logger={info(){}};
let db,store,queries;
before(async()=>{
  db=new PGlite();for(const statement of schema)await db.exec(statement);
  store=createStore(env,{sqlClient:{query:async(q,p)=>{queries.push(q);return (await db.query(q,p)).rows;}}});
});
after(async()=>db.close());
async function fixture(){
  await db.exec('DELETE FROM comm_reviews; DELETE FROM comm_outbox; DELETE FROM comm_orders; DELETE FROM comm_events; DELETE FROM comm_preview_events; DELETE FROM comm_rate');
  queries=[];
  await db.query(`INSERT INTO comm_orders(reference,session_id,customer,items,printful_id,unresolved,reconcile_reason)
    VALUES($1,'cs_fixture',$2,$3,123,false,'event')`,[reference,JSON.stringify({email:'fixture@example.com'}),JSON.stringify([{productId:430697388,name:'Fixture'}])]);
  const f={gets:[],stripeReads:0,order:{id:123,store_id:Number(STORE_ID),external_id:reference,status:'fulfilled'},
    items:[{id:1,quantity:1}],shipments:[{id:456,shipment_status:'shipped',delivery_status:'delivered',
      shipped_at:new Date(Date.now()-4*DAY).toISOString(),delivered_at:new Date(Date.now()-DAY).toISOString(),
      shipment_items:[{order_item_id:1,quantity:1}]}],
    session:{id:'cs_fixture',livemode:true,metadata:{store_id:STORE_ID},payment_status:'paid',
      payment_intent:{latest_charge:{refunded:false,amount_refunded:0,disputed:false}}}};
  f.service=createService({env,store,dispatch:forbidden,
    stripe:{checkout:{sessions:{retrieve:async()=>{f.stripeReads++;return f.session;}}}},
    fetchImpl:async(url,options)=>{
      assert.equal(options.method,'GET');assert.equal(new URL(url).origin,'https://api.printful.com');f.gets.push(url);
      const path=new URL(url).pathname;
      if(f.onRead)await f.onRead(path);
      if(f.page)return {ok:true,json:async()=>f.page(new URL(url))};
      return {ok:true,json:async()=>({data:path.endsWith('/order-items')?f.items:path.endsWith('/shipments')?f.shipments:f.order,_links:{}})};
    }});
  f.run=()=>runCommunications({env,mode:'fallback',storeFactory:()=>store,serviceFactory:()=>f.service,dispatch:forbidden});
  return f;
}
async function row(key){return (await db.query('SELECT * FROM comm_outbox WHERE key=$1',[key])).rows[0];}
test('owner review notifications yield to urgent owner alerts and receipts',async()=>{
  await fixture();
  for(const [key,kind] of [['owner-review/fixture','owner_alert'],['receipt/fixture','receipt'],
    ['owner/fixture','owner_alert'],['contact/fixture','contact']]){
    await store.enqueue(key,kind,reference,{to:['hello@localjagoff.com']});
  }
  const claimed=[];
  for(let i=0;i<4;i++)claimed.push((await store.claim()).key);
  assert.deepEqual(claimed,['owner/fixture','receipt/fixture','contact/fixture','owner-review/fixture']);
});
async function dueReview(f){
  f.shipments[0].shipped_at=new Date(Date.now()-20*DAY).toISOString();
  f.shipments[0].delivered_at=new Date(Date.now()-10*DAY).toISOString();
  await f.run();
}
function lifecycle(type='order_updated'){
  return {type,store_id:Number(STORE_ID),occurred_at:new Date().toISOString(),retries:0,
    data:{order:{id:123,store_id:Number(STORE_ID),external_id:reference},shipment:{id:456}}};
}
async function notify(event,{preview=false,tamper=false,storeFactory=()=>store}={}){
  const body=JSON.stringify(event),raw=body+(tamper?' ':'');
  const req=Readable.from([Buffer.from(raw)]);req.method='POST';req.headers={
    'x-pf-webhook-public-key':env.PRINTFUL_WEBHOOK_PUBLIC_KEY,
    'x-pf-webhook-signature':crypto.createHmac('sha256',Buffer.from(env.PRINTFUL_WEBHOOK_SECRET,'hex')).update(body).digest('hex')};
  const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await createPrintfulNotificationHandler({env:{...env,VERCEL_ENV:preview?'preview':'production'},storeFactory,serviceFactory:forbidden})(req,res);
  return res;
}
function catalog(){return {type:'catalog_stock_updated',occurred_at:new Date(Date.now()-3000).toISOString(),
  retries:0,store_id:Number(STORE_ID),data:[{catalog_product_id:71,catalog_variant_id:4011,techniques:['dtg'],availability:'in stock'}]};}

test('real SQL persists four-day delivery review, excludes terminal polling, and preserves token on replay',async()=>{
  const f=await fixture();await f.run();
  const saved=await store.order(reference),job=await row(`review/${reference}`);
  const due=Date.parse(f.shipments[0].delivered_at)+4*DAY;
  assert.equal(saved.review_due_at.getTime(),due);assert.equal(job.next_attempt_at.getTime(),due);
  assert.equal(saved.lifecycle_complete,true);assert.equal(saved.next_due_at,null);
  assert.equal(await store.claimReconciliation('fallback'),undefined);
  assert.equal(await store.claim(`review/${reference}`),undefined);
  await f.service.reconcile(reference);
  assert.equal((await store.order(reference)).review_token_hash,saved.review_token_hash);
  assert.equal((await row(job.key)).payload_hash,job.payload_hash);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='review'")).rows[0].n,1);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='delivery'")).rows[0].n,1);
  const delivered=await row(`delivery/${reference}/456`);
  const reviewLink=job.payload.text.match(/https:\/\/www\.localjagoff\.com\/review#[a-f0-9]{64}/)[0];
  assert.ok(!delivered.payload.text.includes(reviewLink));
  assert.doesNotMatch(delivered.payload.text,/\/review#/);
  assert.equal(delivered.status,'pending');
});

test('delivery job gets provider details once and replay cannot rewrite its payload',async()=>{
  const f=await fixture();
  f.shipments[0].carrier='OnTrac Ground';
  f.shipments[0].tracking_number='PRIVATE-NUMBER';
  f.shipments[0].tracking_url='https://tracking.example.test/delivery';
  await f.run();
  const key=`delivery/${reference}/456`,original=await row(key);
  assert.match(original.payload.html,/Delivered by OnTrac Ground/);
  assert.match(original.payload.html,/VIEW DELIVERY DETAILS/);
  assert.match(original.payload.text,/Delivery details: https:\/\/tracking\.example\.test\/delivery/);
  assert.doesNotMatch(original.payload.html,/PRIVATE-NUMBER/);
  f.shipments[0].tracking_url='https://tracking.example.test/changed';
  await f.service.reconcile(reference);
  const replay=await row(key);
  assert.equal(replay.payload_hash,original.payload_hash);
  assert.deepEqual(replay.payload,original.payload);
});

test('fresh delivery check suppresses a returned package and preserves one provider send',async()=>{
  const f=await fixture();await f.run();
  const key=`delivery/${reference}/456`;let sends=0;
  f.shipments[0].delivery_status='returned';
  assert.equal((await deliver(store,{key,env,beforeDelivery:f.service.beforeDelivery,
    send:async()=>{sends++;return {id:'fixture'};},logger})).outcome,'suppressed');
  assert.equal(sends,0);
  f.shipments[0].delivery_status='delivered';
  assert.equal((await deliver(store,{key,env,beforeDelivery:f.service.beforeDelivery,
    send:async()=>{sends++;return {id:'fixture'};},logger})).outcome,'no_due_job');
  assert.equal(sends,0);
  await db.query("UPDATE comm_outbox SET status='pending',last_error=NULL WHERE key=$1",[key]);
  assert.equal((await deliver(store,{key,env,beforeDelivery:f.service.beforeDelivery,
    send:async()=>{sends++;return {id:'00000000-0000-4000-8000-000000000001'};},logger})).outcome,'sent');
  assert.equal((await deliver(store,{key,env,beforeDelivery:f.service.beforeDelivery,
    send:async()=>{sends++;return {id:'fixture'};},logger})).outcome,'no_due_job');
  assert.equal(sends,1);
  assert.equal((await row(key)).provider_id,'00000000-0000-4000-8000-000000000001');
});

test('submitting the legitimate review suppresses the four-day reminder before it can send',async()=>{
  const f=await fixture();await f.run();
  const review=await row(`review/${reference}`);
  const token=review.payload.text.match(/\/review#([a-f0-9]{64})/)[1];
  const req={method:'POST',headers:{origin:'https://www.localjagoff.com','content-type':'application/json'},
    socket:{remoteAddress:'192.0.2.1'},body:{action:'submit',token,productId:430697388,
      rating:4,displayName:'Fixture',text:'The product arrived.'}};
  const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await createReviewsHandler({env:{...env,SITE_URL:'https://www.localjagoff.com',
    COMMUNICATIONS_SECRET:'fixture-only-'.repeat(4)},storeFactory:()=>store})(req,res);
  assert.equal(res.code,201);
  assert.equal((await row(review.key)).status,'suppressed');
  assert.equal((await f.service.beforeReview(reference)).reason,'review_submitted');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_reviews WHERE order_ref=$1',[reference])).rows[0].n,1);
  assert.equal((await db.query('SELECT social_share_consent FROM comm_reviews WHERE order_ref=$1',[reference])).rows[0].social_share_consent,false);
  const ownerJobs=(await db.query("SELECT key,kind,payload,payload_hash FROM comm_outbox WHERE kind='owner_alert' AND key LIKE 'owner-review/%'")).rows;
  assert.equal(ownerJobs.length,1);
  const newReview=(await db.query('SELECT id FROM comm_reviews WHERE order_ref=$1',[reference])).rows[0];
  assert.equal(ownerJobs[0].key,`owner-review/${newReview.id}`);
  assert.equal(ownerJobs[0].payload_hash,hash(ownerJobs[0].payload));
  assert.deepEqual(ownerJobs[0].payload.to,['hello@localjagoff.com']);
  assert.equal(ownerJobs[0].payload.bcc,undefined);
  assert.equal(ownerJobs[0].payload.subject,'New Local Jagoff review awaiting approval');
  assert.match(ownerJobs[0].payload.text,/Fixture left a 4\/5 review/);
  assert.match(ownerJobs[0].payload.text,/Product: Fixture/);
  assert.match(ownerJobs[0].payload.text,/Review: The product arrived/);
  assert.match(ownerJobs[0].payload.text,/Social media permission: No/);
  assert.match(ownerJobs[0].payload.text,/https:\/\/www\.localjagoff\.com\/admin\/reviews/);
  assert.doesNotMatch(JSON.stringify(ownerJobs[0].payload),/fixture@example\.com|\/review#|cs_fixture|shipping address/);
  const duplicate={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await createReviewsHandler({env:{...env,SITE_URL:'https://www.localjagoff.com',
    COMMUNICATIONS_SECRET:'fixture-only-'.repeat(4)},storeFactory:()=>store})(req,duplicate);
  assert.equal(duplicate.code,200);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE key LIKE 'owner-review/%'")).rows[0].n,1);
  const sent=await deliver(store,{key:ownerJobs[0].key,env,send:async()=>({id:'00000000-0000-4000-8000-000000000010'}),logger});
  assert.equal(sent.outcome,'sent');
  assert.equal((await deliver(store,{key:ownerJobs[0].key,env,send:forbidden,logger})).outcome,'no_due_job');
  assert.equal((await deliver(store,{key:review.key,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'no_due_job');
});

test('review and owner alert insert roll back together if alert persistence fails',async()=>{
  const f=await fixture();await f.run();
  const token=(await row(`review/${reference}`)).payload.text.match(/\/review#([a-f0-9]{64})/)[1];
  await db.exec(`CREATE FUNCTION reject_owner_review_alert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.key LIKE 'owner-review/%' THEN RAISE EXCEPTION 'fixture_alert_failure'; END IF;
    RETURN NEW; END $$`);
  await db.exec(`CREATE TRIGGER reject_owner_review_alert BEFORE INSERT ON comm_outbox
    FOR EACH ROW EXECUTE FUNCTION reject_owner_review_alert()`);
  try {
    const req={method:'POST',headers:{origin:'https://www.localjagoff.com','content-type':'application/json'},
      socket:{remoteAddress:'192.0.2.1'},body:{action:'submit',token,productId:430697388,
        rating:5,displayName:'Fixture',text:''}};
    const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await createReviewsHandler({env:{...env,SITE_URL:'https://www.localjagoff.com',
      COMMUNICATIONS_SECRET:'fixture-only-'.repeat(4)},storeFactory:()=>store})(req,res);
    assert.equal(res.code,503);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_reviews')).rows[0].n,0);
    assert.equal((await row(`review/${reference}`)).status,'pending');
  } finally {
    await db.exec('DROP TRIGGER reject_owner_review_alert ON comm_outbox');
    await db.exec('DROP FUNCTION reject_owner_review_alert()');
  }
});

test('social-use consent persists for an honest low rating but is private in public review output',async()=>{
  const f=await fixture();await f.run();
  const token=(await row(`review/${reference}`)).payload.text.match(/\/review#([a-f0-9]{64})/)[1];
  const handler=createReviewsHandler({env:{...env,SITE_URL:'https://www.localjagoff.com',
    COMMUNICATIONS_SECRET:'fixture-only-'.repeat(4)},storeFactory:()=>store});
  const response=()=>({setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
  const req={method:'POST',headers:{origin:'https://www.localjagoff.com','content-type':'application/json'},
    socket:{remoteAddress:'192.0.2.1'},body:{action:'submit',token,productId:430697388,
      rating:1,displayName:'Fixture',text:'Needs work.',socialShareConsent:true}};
  const submitted=response();await handler(req,submitted);assert.equal(submitted.code,201);
  const saved=(await db.query('SELECT rating,social_share_consent,status FROM comm_reviews WHERE order_ref=$1',[reference])).rows[0];
  assert.deepEqual(saved,{rating:1,social_share_consent:true,status:'pending'});
  await db.query("UPDATE comm_reviews SET status='approved' WHERE order_ref=$1",[reference]);
  const publicResponse=response();await handler({...req,method:'GET',query:{productId:'430697388'}},publicResponse);
  assert.equal(publicResponse.code,200);assert.equal(publicResponse.body.reviews.length,1);
  assert.equal(publicResponse.body.reviews[0].rating,1);
  assert.equal('social_share_consent' in publicResponse.body.reviews[0],false);
  assert.equal('order_ref' in publicResponse.body.reviews[0],false);
});

test('first product review cancels the reminder without invalidating the second product invitation',async()=>{
  const f=await fixture();
  f.items.push({id:2,quantity:1});
  f.shipments[0].shipment_items.push({order_item_id:2,quantity:1});
  await db.query('UPDATE comm_orders SET items=$2 WHERE reference=$1',[reference,JSON.stringify([
    {productId:430697388,name:'First item'},{productId:430697389,name:'Second item'}])]);
  await f.run();
  const token=(await row(`review/${reference}`)).payload.text.match(/\/review#([a-f0-9]{64})/)[1];
  const originalHash=(await store.order(reference)).review_token_hash;
  const handler=createReviewsHandler({env:{...env,SITE_URL:'https://www.localjagoff.com',
    COMMUNICATIONS_SECRET:'fixture-only-'.repeat(4)},storeFactory:()=>store});
  const response=()=>({setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
  const req={method:'POST',headers:{origin:'https://www.localjagoff.com','content-type':'application/json'},
    socket:{remoteAddress:'192.0.2.1'}};
  let res=response();await handler({...req,body:{action:'submit',token,productId:430697388,
    rating:1,displayName:'Fixture',text:'First item.',socialShareConsent:false}},res);
  assert.equal(res.code,201);assert.equal((await row(`review/${reference}`)).status,'suppressed');
  res=response();await handler({...req,body:{action:'open',token}},res);
  assert.equal(res.code,200);assert.deepEqual(res.body.products.map(p=>p.submitted),[true,false]);
  res=response();await handler({...req,body:{action:'submit',token,productId:430697389,
    rating:5,displayName:'Fixture',text:'Second item.',socialShareConsent:true}},res);
  assert.equal(res.code,201);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_reviews WHERE order_ref=$1',[reference])).rows[0].n,2);
  const ownerJobs=(await db.query("SELECT key,payload FROM comm_outbox WHERE key LIKE 'owner-review/%' ORDER BY created_at")).rows;
  assert.equal(ownerJobs.length,2);
  assert.equal(new Set(ownerJobs.map(j=>j.key)).size,2);
  assert.ok(ownerJobs.some(j=>j.payload.text.includes('Product: First item')));
  assert.ok(ownerJobs.some(j=>j.payload.text.includes('Product: Second item')));
  assert.equal(ownerJobs.some(j=>j.payload.text.includes('Review: Rating only')),false);
  assert.equal((await store.order(reference)).review_token_hash,originalHash);
});

test('real SQL persists conservative final-package ETA plus four days and keeps polling',async()=>{
  const f=await fixture();f.shipments[0].delivery_status='in_transit';delete f.shipments[0].delivered_at;
  const date=new Date(Date.now()+2*DAY).toISOString().slice(0,10);
  f.shipments[0].estimated_delivery={to_date:date};await f.run();
  const due=Date.parse(date+'T23:59:59.999Z')+12*3600000+4*DAY;
  assert.equal((await store.order(reference)).review_due_at.getTime(),due);
  assert.equal((await row(`review/${reference}`)).next_attempt_at.getTime(),due);
  assert.equal((await store.order(reference)).lifecycle_complete,false);
});

test('removed hold resumes shipment mail but not processing mail while keeping reviews suppressed',async()=>{
  const f=await fixture(),shipments=f.shipments;
  f.order.status='onhold';f.shipments=[];
  await f.run();
  assert.equal((await store.order(reference)).suppress_reviews,true);
  assert.equal((await store.order(reference)).lifecycle_complete,false);
  assert.equal(await store.claim(),undefined);

  f.order.status='inprocess';await notify(lifecycle('order_remove_hold'));
  assert.equal((await f.run()).outcome,'reconciled');
  assert.equal(await row(`processing/${reference}`),undefined);
  assert.equal((await store.order(reference)).suppress_reviews,true);
  assert.equal((await store.order(reference)).lifecycle_complete,false);

  f.order.status='fulfilled';f.shipments=shipments;await notify(lifecycle('shipment_sent'));
  await f.run();await f.service.reconcile(reference);
  assert.equal((await row(`shipment/${reference}/456`)).status,'pending');
  assert.equal(await row(`review/${reference}`),undefined);
  assert.equal((await store.order(reference)).suppress_reviews,true);
  assert.equal((await store.order(reference)).lifecycle_complete,true);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_outbox')).rows[0].n,2);
});
test('real SQL grants exactly one durable Printful create attempt for an unlinked order',async()=>{
  const f=await fixture();
  await db.query('UPDATE comm_orders SET printful_id=NULL WHERE reference=$1',[reference]);
  assert.equal(await f.service.claimCreate(reference),true);
  assert.equal(await f.service.claimCreate(reference),false);
  const rows=(await db.query("SELECT kind FROM comm_events WHERE identity=$1",[`fulfillment-create/${reference}`])).rows;
  assert.deepEqual(rows.map(row=>row.kind),['fulfillment_create_attempt']);
});

test('missing review ETA still queues valid shipment mail once and alerts only for review timing',async()=>{
  const f=await fixture();f.shipments[0].delivery_status='in_transit';delete f.shipments[0].delivered_at;
  f.shipments[0].tracking_url='https://example.com/tracking';
  assert.equal((await f.run()).outcome,'reconciled');
  const shipment=await row(`shipment/${reference}/456`);
  assert.equal(shipment.status,'pending');
  assert.deepEqual(shipment.payload.to,['fixture@example.com']);
  assert.match(shipment.payload.text,/https:\/\/example.com\/tracking/);
  assert.equal(await row(`review/${reference}`),undefined);
  const saved=await store.order(reference);
  assert.equal(saved.review_manual_reason,null);
  assert.equal(saved.lifecycle_complete,false);
  assert.equal((await row(`lifecycle-alert/${reference}`)).kind,'owner_alert');
  await f.service.reconcile(reference);
  assert.equal((await row(shipment.key)).payload_hash,shipment.payload_hash);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_outbox')).rows[0].n,2);
});

test('transactional insert still rejects a cancellation arriving after the trusted snapshot',async()=>{
  const f=await fixture();f.order.status='inprocess';
  const query=store.query;let injected=false;
  store.query=async(q,p)=>{
    if(q.includes('jsonb_to_recordset')&&!injected){injected=true;await notify(lifecycle('order_canceled'));}
    return query(q,p);
  };
  try{await f.run();}finally{store.query=query;}
  assert.equal(injected,true);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_outbox')).rows[0].n,0);
  assert.equal((await store.order(reference)).suppress_reviews,true);
  assert.equal((await store.order(reference)).lifecycle_complete,false);
});

test('fulfilled missing purchased items or email stops polling with one durable priority alert',async()=>{
  for(const change of [
    async()=>db.query("UPDATE comm_orders SET items='[]'"),
    async()=>db.query("UPDATE comm_orders SET customer='{}'"),
    async f=>{f.page=url=>url.pathname.endsWith('/shipments')?{data:null}:{data:url.pathname.endsWith('/order-items')?f.items:f.order,_links:{}};},
  ]){
    const f=await fixture();await change(f);assert.equal((await f.run()).outcome,'manual_review_required');
    const saved=await store.order(reference);assert.ok(saved.review_manual_reason);assert.equal(saved.next_due_at,null);
    assert.equal(await store.claimReconciliation(),undefined);assert.equal(await row(`review/${reference}`),undefined);
    const alert=await store.claim();assert.equal(alert.kind,'owner_alert');assert.match(alert.payload.subject,/HIGH PRIORITY/);
    await store.finish(alert,'sent',{providerId:'fixture-alert'});await f.service.reconcile(reference);
    assert.equal((await row(alert.key)).status,'sent');assert.equal(await store.claim(),undefined);
  }
});

test('missing shipments alert the owner but stay eligible for a later provider delivery',async()=>{
  const f=await fixture();f.shipments=[];
  assert.equal((await f.run()).outcome,'reconciled');
  assert.equal((await store.order(reference)).lifecycle_complete,false);
  assert.equal((await row(`lifecycle-alert/${reference}`)).kind,'owner_alert');
  assert.equal(await row(`delivery/${reference}/456`),undefined);
});

test('pagination stops after two pages per collection and bulk shipment enqueue is one SQL statement',async()=>{
  const f=await fixture();f.order.status='inprocess';
  f.page=url=>{
    const collection=url.pathname.endsWith('/order-items')?'items':url.pathname.endsWith('/shipments')?'shipments':null;
    if(!collection)return {data:f.order};
    const second=url.searchParams.has('offset');
    return {data:collection==='items'?[{id:second?2:1,quantity:1}]:[{...f.shipments[0],id:second?457:456}],
      paging:{total:2},_links:second?{}:{next:{href:url.pathname+'?offset=1'}}};
  };
  await f.run();assert.equal(f.gets.length,5);assert.equal(f.stripeReads,1);
  assert.equal(queries.filter(q=>q.includes('jsonb_to_recordset')).length,1);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='shipment'")).rows[0].n,2);
});

test('third-page requirement fails closed with scheduled backoff and no partial shipment or review queue',async()=>{
  const f=await fixture();f.order.status='inprocess';
  f.page=url=>url.pathname.endsWith('/order-items')?{data:[{id:Number(url.searchParams.get('offset')||0)+1,quantity:1}],
    paging:{total:3},_links:{next:{href:url.pathname+'?offset='+((Number(url.searchParams.get('offset'))||0)+1)}}}:{data:f.order};
  assert.equal((await f.run()).outcome,'reconciliation_retry_scheduled');assert.equal(f.gets.length,3);
  assert.equal((await store.order(reference)).reconcile_reason,'retry:1');
  assert.equal(await store.claim(),undefined);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind<>'owner_alert'")).rows[0].n,0);
});

test('large package lists persist shipment and delivery jobs in four-message batches without duplicates',async()=>{
  const f=await fixture();
  f.items=Array.from({length:9},(_,i)=>({id:i+1,quantity:1}));
  f.shipments=f.items.map(i=>({...f.shipments[0],id:100+i.id,shipment_items:[{order_item_id:i.id,quantity:1}]}));
  for(const [index,expected] of ['reconciled_partial','reconciled_partial','reconciled_partial','reconciled_partial','reconciled'].entries()){
    if(index)await db.query('UPDATE comm_orders SET next_due_at=now()-interval \'1 second\' WHERE reference=$1',[reference]);
    assert.equal((await f.run()).outcome,expected);
    const saved=await store.order(reference);
    assert.equal(saved.lifecycle_complete,index===4);
    if(index<4){assert.equal(saved.reconcile_reason,'event');assert.ok(Date.parse(saved.next_due_at)<Date.now()+20000);}
    assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='shipment'")).rows[0].n,Math.min(9,4*(index+1)));
  }
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='delivery'")).rows[0].n,9);
  assert.equal(await store.claimReconciliation(),undefined);
  const before=(await db.query('SELECT key,payload_hash FROM comm_outbox ORDER BY key')).rows;
  await f.service.reconcile(reference);
  assert.deepEqual((await db.query('SELECT key,payload_hash FROM comm_outbox ORDER BY key')).rows,before);
});

test('missing review date alerts once while all package batches continue polling',async()=>{
  const f=await fixture();f.items=[{id:1,quantity:6}];
  f.shipments=Array.from({length:6},(_,i)=>({...f.shipments[0],id:100+i,delivery_status:'in_transit',delivered_at:undefined}));
  assert.equal((await f.run()).outcome,'reconciled_partial');
  assert.equal((await row(`lifecycle-alert/${reference}`)).status,'pending');
  await db.query('UPDATE comm_orders SET next_due_at=now()-interval \'1 second\' WHERE reference=$1',[reference]);
  assert.equal((await f.run()).outcome,'reconciled');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='shipment'")).rows[0].n,6);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='owner_alert'")).rows[0].n,1);
  assert.equal((await store.order(reference)).lifecycle_complete,false);
});

test('claimed order snapshot avoids a duplicate database read without weakening concurrent-event fences',async()=>{
  const f=await fixture(),original=store.order;
  store.order=()=>assert.fail('claimed snapshot already contains the order');
  try{assert.equal((await f.run()).outcome,'reconciled');}finally{store.order=original;}
});

test('pagination rejects foreign origins, repeated pages, changed paths and inconsistent totals before sends',async()=>{
  for(const next of ['https://attacker.test/v2/orders/123/order-items','/v2/orders/123/order-items','/v2/orders/999/order-items']){
    const f=await fixture();f.order.status='inprocess';
    f.page=url=>url.pathname.endsWith('/order-items')?{data:f.items,_links:{next:{href:next}}}:{data:f.order};
    assert.equal((await f.run()).outcome,'reconciliation_retry_scheduled');assert.equal(f.gets.length,2);
  }
  const f=await fixture();f.order.status='inprocess';f.page=url=>url.pathname.endsWith('/order-items')?
    {data:f.items,paging:{total:url.search?3:2},_links:url.search?{}:{next:{href:url.pathname+'?offset=1'}}}:{data:f.order};
  assert.equal((await f.run()).outcome,'reconciliation_retry_scheduled');assert.equal(f.gets.length,3);
});

test('signed event during real SQL lease survives stale snapshot; replay cannot wake completed order',async()=>{
  const f=await fixture(),event=lifecycle();let injected=false;
  f.onRead=async()=>{if(!injected){injected=true;assert.equal((await notify(event)).code,200);}};
  assert.equal((await f.run()).outcome,'event_during_reconciliation');assert.equal(await row(`review/${reference}`),undefined);
  assert.equal((await store.order(reference)).lifecycle_complete,false);
  delete f.onRead;await f.run();assert.equal((await store.order(reference)).lifecycle_complete,true);
  assert.equal((await notify({...event,retries:4})).code,200);assert.equal(await store.claimReconciliation(),undefined);
  assert.equal(Number((await store.order(reference)).reconcile_generation),1);
});

test('review final SQL fence prevents a refund event arriving before attempt preparation from sending',async()=>{
  const f=await fixture();await dueReview(f);
  const original=store.prepareAttempt;store.prepareAttempt=async(...args)=>{assert.equal((await notify(lifecycle('order_refunded'))).code,200);return original(...args);};
  try{
    const result=await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger});
    assert.equal(result.outcome,'review_changed_before_send');assert.equal((await row(`review/${reference}`)).first_attempt_at,null);
  }finally{store.prepareAttempt=original;}
  const result=await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger});
  assert.equal(result.outcome,'no_due_job');
  await db.query("UPDATE comm_outbox SET next_attempt_at=now()-interval '1 second' WHERE kind='review'");
  assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'suppressed');
});

test('review event arriving during provider reads defers without first attempt',async()=>{
  const f=await fixture();await dueReview(f);let injected=false;
  f.onRead=async()=>{if(!injected){injected=true;await notify(lifecycle());}};
  assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'pending');
  assert.equal((await row(`review/${reference}`)).first_attempt_at,null);
});

test('new event racing a terminal manual-review write preserves the queued review for fresh reconciliation',async()=>{
  const f=await fixture();await dueReview(f);f.shipments=[];
  const query=store.query;let injected=false;
  store.query=async(q,p)=>{
    if(q.startsWith('WITH stopped')&&!injected){injected=true;await notify(lifecycle());}
    return query(q,p);
  };
  try{
    assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'pending');
    assert.equal((await store.order(reference)).review_manual_reason,null);
    assert.equal(await row(`lifecycle-alert/${reference}`),undefined);
  }finally{store.query=query;}
});

test('review freshness fence rejects stale checks and expired leases in actual SQL',async()=>{
  const f=await fixture();await dueReview(f);const job=await store.claim(`review/${reference}`);
  assert.equal(await store.prepareAttempt(job,{generation:0,checkedAt:Date.now()-61000}),'review_changed_before_send');
  await db.query("UPDATE comm_outbox SET lease_until=now()-interval '1 second' WHERE key=$1",[job.key]);
  assert.equal(await store.prepareAttempt(job,{generation:0,checkedAt:Date.now()}),'review_changed_before_send');
  assert.equal((await row(job.key)).first_attempt_at,null);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_rate WHERE bucket='mail-attempts'")).rows[0].n,0);
});

test('atomic attempt preparation enforces the mail cap without marking a rejected attempt',async()=>{
  await fixture();
  await db.query("SELECT comm_take_rate('mail-attempts',86400,80) FROM generate_series(1,80)");
  await store.enqueue('quota-fixture','processing',reference,{to:['fixture@example.invalid'],text:'fixture'});
  const job=await store.claim('quota-fixture');
  assert.equal(await store.prepareAttempt(job),'daily_mail_budget');
  assert.equal((await row(job.key)).first_attempt_at,null);
  assert.equal((await db.query("SELECT count FROM comm_rate WHERE bucket='mail-attempts'")).rows[0].count,80);
  await db.query("DELETE FROM comm_rate WHERE bucket='mail-attempts'");
  assert.equal(await store.prepareAttempt(job),'ready');
  const started=(await row(job.key)).first_attempt_at;
  assert.ok(started);
  assert.equal(await store.prepareAttempt(job),'ready');
  assert.deepEqual((await row(job.key)).first_attempt_at,started);
  await db.query("UPDATE comm_outbox SET claim_token='00000000-0000-4000-8000-000000000009' WHERE key=$1",[job.key]);
  await assert.rejects(store.prepareAttempt(job),/outbox_claim_lost/);
  assert.equal((await db.query("SELECT count FROM comm_rate WHERE bucket='mail-attempts'")).rows[0].count,2);
});

test('review due time moves to fresh delivery plus four days without changing immutable payload',async()=>{
  const f=await fixture();await dueReview(f);const before=await row(`review/${reference}`);
  f.shipments[0].delivered_at=new Date(Date.now()-DAY).toISOString();
  assert.equal((await deliver(store,{key:before.key,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'pending');
  const after=await row(before.key),due=Date.parse(f.shipments[0].delivered_at)+4*DAY;
  assert.equal((await store.order(reference)).review_due_at.getTime(),due);
  assert.ok(Math.abs(after.next_attempt_at.getTime()-due)<1100);assert.equal(after.payload_hash,before.payload_hash);
});

test('refund, cancel, return and both replacement flags prevent review sending',async()=>{
  for(const change of [f=>{f.session.payment_intent.latest_charge.refunded=true;},f=>{f.order.status='canceled';},
    f=>{f.shipments[0].delivery_status='returned';},f=>{f.shipments[0].is_reshipment=true;},f=>{f.shipments[0].reshipment=true;}]){
    const f=await fixture();await dueReview(f);change(f);
    const expected=f.order.status==='canceled'?'pending':'suppressed';
    assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,expected);
    if(expected==='pending')assert.equal((await row(`review/${reference}`)).last_error,'whole_order_not_shipped');
    assert.equal((await row(`review/${reference}`)).first_attempt_at,null);
  }
});

test('initial provider parse failure defers review with persisted retry state',async()=>{
  const f=await fixture();await dueReview(f);f.page=()=>({future_provider_shape:[]});
  assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send:forbidden,logger})).outcome,'review_check_unavailable');
  assert.equal((await row(`review/${reference}`)).last_error,'review_check_unavailable:1');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM comm_outbox WHERE kind='owner_alert'")).rows[0].n,0);
});

test('accepted review whose persistence failed replays the same provider key and never creates a second invitation',async()=>{
  const f=await fixture();await dueReview(f);const accepted=new Set(),keys=[];
  const send=async(payload,key)=>{keys.push(key);accepted.add(key);return {id:'fixture-provider-id'};};
  const original=store.finish;let failed=false;
  store.finish=async(job,status,options)=>{if(status==='sent'&&!failed){failed=true;throw new Error('fixture persistence outage');}return original(job,status,options);};
  try{await assert.rejects(deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send,logger}),/persistence outage/);}
  finally{store.finish=original;}
  await db.query("UPDATE comm_outbox SET lease_until=now()-interval '1 second' WHERE kind='review'");
  assert.equal((await deliver(store,{key:`review/${reference}`,env,beforeReview:f.service.beforeReview,send,logger})).outcome,'sent');
  assert.equal(keys.length,2);assert.equal(accepted.size,1);await f.service.reconcile(reference);
  assert.equal(await store.claim(`review/${reference}`),undefined);
});

test('signed real-shaped catalog Preview persists identity, age and store once with no order/outbox mutation',async()=>{
  await fixture();const before=await store.order(reference),event=catalog();
  assert.throws(()=>printfulEventIdentity(event,STORE_ID),/invalid_printful_event/);
  assert.equal((await notify(event,{preview:true,storeFactory:config=>{
    assert.equal(config.COMMUNICATIONS_ENABLED,'true');return store;
  }})).body.outcome,'preview_catalog_transport_persisted');
  assert.equal((await notify({...event,retries:3},{preview:true})).code,200);
  const rows=(await db.query('SELECT * FROM comm_preview_events')).rows;assert.equal(rows.length,1);
  assert.equal(rows[0].identity,catalogPreviewIdentity(event).identity);assert.equal(Number(rows[0].store_id),Number(STORE_ID));
  assert.ok(rows[0].age_seconds>=3);assert.equal(rows[0].occurred_at.getTime(),Date.parse(event.occurred_at));
  assert.deepEqual(await store.order(reference),before);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_outbox')).rows[0].n,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM comm_events')).rows[0].n,0);
});

test('catalog Preview rejects tampering, wrong store, age, malformed data and production before storage',async()=>{
  await fixture();
  for(const event of [{...catalog(),store_id:0},{...catalog(),occurred_at:new Date(Date.now()-8*DAY).toISOString()},
    {...catalog(),occurred_at:new Date(Date.now()+6*60000).toISOString()},{...catalog(),data:{order:{id:123}}},
    {...catalog(),data:[{catalog_product_id:71}]},{...catalog(),retries:-1}]){
    assert.equal((await notify(event,{preview:true,storeFactory:forbidden})).code,400);
  }
  assert.equal((await notify(catalog(),{preview:true,tamper:true,storeFactory:forbidden})).code,400);
  assert.equal((await notify(catalog(),{storeFactory:forbidden})).code,400);
  assert.equal((await notify(catalog(),{preview:true,storeFactory:()=>({query:async()=>{throw new Error('fixture offline');}})})).code,503);
});

test('verified links retire only untouched owner warnings and recover previously claimed alerts once',async()=>{
  await fixture();
  const sqlClient={query:(q,p)=>db.query(q,p).then(r=>r.rows),transaction:jobs=>Promise.all(jobs)};
  const s=createStore(env,{sqlClient}),key='owner/'+reference,notice={subject:'HIGH PRIORITY: fixture'},recovery={subject:'RECOVERED: fixture'};
  await s.enqueue(key,'owner_alert',reference,notice);
  await db.query('UPDATE comm_orders SET unresolved=true');
  await s.resolveOwner(reference,recovery);
  assert.equal((await row(key)).status,'pending');
  await s.link(reference,123);
  await s.resolveOwner(reference,recovery);await s.resolveOwner(reference,recovery);
  assert.equal((await row(key)).status,'suppressed');
  assert.equal(await s.claim(key),undefined);
  assert.equal(await s.hasJob('owner-recovery/'+reference),false);
  await fixture();
  await s.enqueue(key,'owner_alert',reference,notice);
  const claimed=await s.claim(key);
  await s.resolveOwner(reference,recovery);await s.resolveOwner(reference,recovery);
  assert.equal((await row(key)).status,'sending');
  assert.deepEqual((await row(key)).payload,notice);
  assert.deepEqual((await row('owner-recovery/'+reference)).payload,recovery);
  await s.finish(claimed,'sent');
  assert.equal((await db.query("SELECT * FROM comm_outbox WHERE kind='owner_recovery'")).rows.length,1);
});
test('pre-release owner success terminates without provider send, quota use or further retries',async()=>{
  await fixture();
  const key='owner/'+reference;
  await store.enqueue(key,'owner_order',reference,{subject:'PAID ORDER: Local Jagoff '+reference});
  assert.equal((await deliver(store,{key,env,send:forbidden,logger})).outcome,'suppressed');
  assert.equal((await row(key)).status,'suppressed');
  assert.equal(await store.claim(key),undefined);
  assert.equal((await db.query('SELECT * FROM comm_rate')).rows.length,0);
});
test('previously queued invitations gain the secondary link once, after eligibility, preserving token on retry',async()=>{
  const f=await fixture();
  f.shipments[0].shipped_at=new Date(Date.now()-7*DAY).toISOString();
  f.shipments[0].delivered_at=new Date(Date.now()-5*DAY).toISOString();
  await f.run();
  const key='review/'+reference,expected=(await row(key)).payload,old={...expected};
  old.html=old.html.replace(/<p style="font-size:14px;"><a [^>]+>You can also[^<]+<\/a><\/p>/,'');
  old.text=old.text.replace(/You can also[^\n]+\n\n/,'');
  assert.doesNotMatch(old.html+old.text,/facebook/);
  await db.query('UPDATE comm_outbox SET payload=$1,payload_hash=$2 WHERE key=$3',[JSON.stringify(old),hash(old),key]);
  const options={env,key,logger,beforeReview:f.service.beforeReview};
  assert.equal((await deliver(store,{...options,send:async()=>{throw Error('offline')}})).outcome,'retry_scheduled');
  const saved=await row(key);
  assert.deepEqual(saved.payload,expected);assert.equal(saved.payload_hash,hash(expected));
  await db.query('UPDATE comm_outbox SET next_attempt_at=now() WHERE key=$1',[key]);
  let accepted;
  assert.equal((await deliver(store,{...options,send:async payload=>{accepted=payload;return {id:'fixture'}}})).outcome,'sent');
  assert.deepEqual(accepted,expected);
});
