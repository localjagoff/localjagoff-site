const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {createService}=require('../lib/communications-service.cjs');
const {createStore,hash}=require('../lib/communications-store.cjs');
const {runCommunications}=require('../lib/communications-runner.cjs');
const {providerFailure,retryPlan}=require('../lib/lifecycle-retry.cjs');
const {deliver}=require('../lib/communications-queue.cjs');
const {STORE_ID}=require('../lib/commerce-policy.cjs');
const env={VERCEL_ENV:'production',COMMUNICATIONS_ENABLED:'true',CUSTOMER_EMAIL_ENABLED:'true',DATABASE_URL:'fake',STRIPE_SECRET_KEY:'sk_live_fixture',PRINTFUL_API_KEY:'fixture'};
const ref='LJ'+'1'.repeat(24);
const saved={reference:ref,session_id:'cs_fixture',printful_id:123,reconcile_generation:1,reconcile_claim:'test',items:[{}],customer:{email:'test@example.com'}};
function service(status,extras={}){
 const reads=[];
 const stripe={checkout:{sessions:{retrieve:async()=>({id:saved.session_id,livemode:true,metadata:{store_id:STORE_ID},payment_status:'paid',payment_intent:{latest_charge:{refunded:false,disputed:false,...extras.charge}}})}}};
 const fetchImpl=async(url,opt)=>{
  assert.equal(opt.method,'GET');reads.push(url);
  if(extras.fail&&url.endsWith(extras.fail))return new Response(null,{status:429,headers:{'retry-after':'950'}});
  const order={id:123,external_id:ref,store_id:STORE_ID,status};
  const items=[{id:1,quantity:1}];
  const shipment={id:9,shipment_status:'shipped',delivery_status:'in_transit',shipped_at:new Date(Date.now()-9*86400000).toISOString(),estimated_delivery:{to_date:new Date(Date.now()-6*86400000).toISOString().slice(0,10)},shipment_items:[{order_item_id:1,quantity:1}],...extras.ship};
  return Response.json({data:url.endsWith('/123')?order:url.endsWith('items')?items:[shipment],_links:{}});
 };
 const store={order:async()=>saved,query:async q=>q.startsWith('SELECT 1')?[]:[{queued_keys:[]}],enqueue:async()=>{}};
 return {...createService({store,env,stripe,fetchImpl}),reads};
}
test('paid draft reads identities only, leaves verification active, never authorizes review',async()=>{
 const s=service('draft');assert.equal((await s.reconcile(ref,saved)).delay,21600);assert.equal(s.reads.length,1);
 assert.equal((await s.beforeReview(ref)).eligible,false);assert.equal(s.reads.length,4);
 assert.equal((await service('draft',{charge:{disputed:true}}).reconcile(ref,saved)).outcome,'review_suppressed');
});
test('rate limits at any Printful endpoint defer and honor Retry-After',async()=>{
 for(const fail of ['/123','order-items','shipments'])await assert.rejects(service('inprocess',{fail}).reconcile(ref,saved),e=>e.status===429&&retryPlan(e,1).delay===950&&!retryPlan(e,1).alert);
 for(const status of [401,403,404])assert.ok(retryPlan(providerFailure('Stripe checkout',{status}),1).alert);
 for(const reason of ['payment_identity_mismatch','fulfillment_identity_mismatch'])assert.ok(retryPlan(Error(reason),1).alert);
});
test('estimated arrivals wait, confirmed whole delivery waits four days, refunded payment never eligible',async()=>{
 const ship=days=>({delivery_status:'delivered',delivered_at:new Date(Date.now()-days*86400000).toISOString()});
 for(const [opts,ok] of [[{},false],[{ship:ship(1)},false],[{ship:ship(5)},true],[{ship:ship(5),charge:{refunded:true}},false]])assert.equal((await service('fulfilled',opts).beforeReview(ref)).eligible,ok);
});
test('Postgres retry, dedup, lease race, fallback and actual outbox gates',async()=>{
 const db=new PGlite();
 try{
 for(const sql of require('../lib/communications-schema.cjs'))await db.exec(sql);
 const store=createStore(env,{sqlClient:{query:async(q,p)=>(await db.query(q,p)).rows}});
 await store.query("INSERT INTO comm_orders(reference,session_id,customer,items,printful_id,unresolved) VALUES($1,'cs_fixture','{}','[]',123,false)",[ref]);
 let last=0;
 for(let i=1;i<=6;i++){
  const result=await runCommunications({env,storeFactory:()=>store,dispatch:async()=>({outcome:'no_due_job'}),serviceFactory:()=>({async reconcile(){throw providerFailure('Printful items',{status:429})}})});
  assert.equal(result.outcome,'reconciliation_retry_scheduled');
  const o=await store.order(ref);assert.equal(o.reconcile_reason,'retry:'+i);assert.equal(o.last_checked_at,null);
  if(i<5)assert.equal(Date.parse(await store.nextFastDue()),Date.parse(o.next_due_at));const due=Date.parse(o.next_due_at)-Date.now();assert.ok(due>last);last=due;
  const alerts=await store.query("SELECT * FROM comm_outbox WHERE kind='owner_alert'");assert.equal(alerts.length,i<5?0:1);
  if(i>=5)assert.match(alerts[0].payload.text,/Printful items HTTP 429/);
  await store.query('UPDATE comm_orders SET next_due_at=now()');
 }
 const job=await store.claimReconciliation('event');assert.equal(await store.claimReconciliation('fallback'),undefined);
 await store.query('UPDATE comm_orders SET reconcile_generation=reconcile_generation+1');
 await store.finishReconciliation(job,{complete:true});assert.equal((await store.order(ref)).reconcile_reason,'event');
 const next=await store.claimReconciliation('event');await store.finishReconciliation(next,{complete:true});assert.equal((await store.order(ref)).lifecycle_complete,true);
 const payload={text:'test'};await store.enqueue('review/'+ref,'review',ref,payload);
 const args={env,key:'review/'+ref,beforeReview:async()=>{throw providerFailure('Stripe checkout',{status:503})},send:async()=>{throw Error('unexpected send')}};
 assert.equal((await deliver(store,args)).outcome,'review_check_unavailable');
 assert.equal((await deliver(store,args)).outcome,'no_due_job');
 const reviews=await store.query("SELECT * FROM comm_outbox WHERE kind='review'");assert.equal(reviews[0].status,'pending');assert.equal(reviews[0].first_attempt_at,null);
 }finally{await db.close()}
});
test('deployed Stripe SDK acknowledges verified durable links once, replays never reset or create',async()=>{
 const Stripe=require('stripe'),{fulfillEvent,externalId}=require('../lib/fulfillment.cjs');
 const stripe=new Stripe('sk_test_fixture'),reference=externalId(saved.session_id);
 assert.equal(typeof stripe.checkout.sessions.update,'undefined');
 const session={id:saved.session_id,mode:'payment',livemode:true,payment_status:'paid',currency:'usd',metadata:{store_id:STORE_ID}};
 stripe.checkout.sessions.retrieve=async()=>session;
 const event={id:'evt_unit',type:'checkout.session.completed',livemode:true,data:{object:{id:session.id}}};
 let links=0,created=0,reads=0;
 const row={...saved,reference,printful_id:null,unresolved:true};
 const store={order:async()=>row,link:async(r,id)=>{links++;assert.equal(r,reference);row.printful_id=id;row.unresolved=false}};
 const svc=createService({store,env,stripe});
 const options={env,stripe,logger:{info(){},error(){}},recordPaid:async()=>{},recordLinked:svc.recordLinked,
  fetchImpl:async(url,init)=>{if(init.method!=='GET')created++;reads++;return Response.json({code:200,result:{id:123,store:STORE_ID,external_id:reference,status:'draft'}})}};
 for(let i=0;i<2;i++)assert.deepEqual(await fulfillEvent(event,options),{received:true,printful_order_id:123});
 assert.equal(links,1);assert.equal(reads,2);assert.equal(created,0);
 row.printful_id=321;await assert.rejects(fulfillEvent(event,options),/retry required/);
 row.printful_id=123;row.session_id='different';await assert.rejects(fulfillEvent(event,options),/retry required/);
 await assert.rejects(fulfillEvent(event,{...options,recordLinked:async()=>undefined}),/retry required/);
 assert.equal(links,1);assert.equal(created,0)
});
