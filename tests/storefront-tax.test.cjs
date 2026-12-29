const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const tax=require('../lib/storefront-tax.cjs');
const {createStore}=require('../lib/tax-store.cjs');
const {createCheckoutHandler}=require('../api/create-checkout-session.js');
const env={COMMUNICATIONS_SECRET:'LOCAL-SYNTHETIC-ONLY-SECRET-32-CHARACTERS',STRIPE_SECRET_KEY:'sk_test_fixture',PRINTFUL_API_KEY:'test-only',SITE_URL:'http://localhost:3035',PA_TAX_ENABLED:'true'};
const address={line1:'100 Synthetic Street',city:'Pittsburgh',state:'PA',postal_code:'15222',country:'US'};
const now=()=>Date.parse('2026-09-30T16:00:00Z');
const store=()=>{const saved=new Map();return {saveCheckoutQuote:async(k,v)=>saved.set(k,v),checkoutQuote:async k=>saved.get(k)};};
const geo=async()=>({state:'PA',county:'Allegheny',confidence:'MATCHED_ADDRESS',provider:'SYNTHETIC_TEST_ONLY'});
const items=[{id:1,variant_id:11,taxCategory:'tshirt',unit_amount:3000,quantity:1,name:'Synthetic tee'},
 {id:2,variant_id:22,taxCategory:'PA_TAXABLE',unit_amount:501,quantity:2,name:'Synthetic sticker'},
 {id:3,variant_id:33,taxCategory:'PA_TAXABLE',unit_amount:999,quantity:1,name:'Synthetic keychain'}];
test('mixed cart quote, fixed and percentage discounts use exact frozen integer totals',async()=>{
 for(const discount of [null,{type:'fixed',amount:901,documented:true,description:'TEST ONLY'}, {type:'percent',basisPoints:1000,documented:true,description:'TEST ONLY'}]){
  const db=store(),r=await tax.calculate(items,499,discount,address,env,{store:db,resolveGeography:geo,now});
  const s=r.quote.taxCalculation.snapshot;
  assert.equal(s.exempt,s.lines[0].net);assert.equal(s.taxable,s.lines[1].net+s.lines[2].net);
  assert.equal(s.lines.reduce((n,l)=>n+l.shipping,0),499);
  const accepted=await tax.accept({items,shipping:499,discount,destination:address,token:r.token,name:'Synthetic Buyer',email:'buyer@example.test',env,store:db,resolveGeography:geo,now});
  const charged=accepted.record.paymentLines.reduce((n,l)=>n+l.price_data.unit_amount*l.quantity,0)+499;
  assert.equal(charged,r.quote.total);assert.equal((await db.checkoutQuote(accepted.key)).quote.total,charged);
 }
});
test('exempt PA checkout needs no county lookup; non-active destination never receives PA tax',async()=>{
 const r=await tax.calculate(items.slice(0,1),499,null,address,env,{store:store(),resolveGeography:async()=>{throw Error('Should not be called');},now});assert.equal(r.quote.tax,0);
 const out=await tax.calculate(items,499,null,{...address,state:'OH'},env,{store:store(),resolveGeography:async()=>{throw Error('Should not be called');},now});assert.equal(out.quote.tax,0);
});
test('address ambiguity, quote tampering, price changes and expired quotes fail closed',async()=>{
 const db=store(),r=await tax.calculate(items,499,null,address,env,{store:db,resolveGeography:geo,now});
 const input={items,shipping:499,discount:null,destination:address,token:r.token,name:'Synthetic Buyer',email:'buyer@example.test',env,store:db,resolveGeography:geo,now};
 await assert.rejects(()=>tax.accept({...input,token:r.token+'x'}),/Review/);
 await assert.rejects(()=>tax.accept({...input,items:items.map(i=>({...i,unit_amount:i.unit_amount+1}))}),/Review/);
 await assert.rejects(()=>tax.accept({...input,destination:{...address,line1:'101 Synthetic Street'}}),/Review/);
 await assert.rejects(()=>tax.accept({...input,now:()=>now()+31*60000}),/Review/);
 await assert.rejects(()=>tax.calculate(items,499,null,address,env,{store:db,resolveGeography:async()=>null,now}),/County/);
});
test('paid snapshot hydration rejects tampered totals and lines; ledger includes paid taxable/exempt split',async()=>{
 const db=store(),r=await tax.calculate(items,499,null,address,env,{store:db,resolveGeography:geo,now});
 const a=await tax.accept({items,shipping:499,discount:null,destination:address,token:r.token,name:'Synthetic Buyer',email:'buyer@example.test',env,store:db,resolveGeography:geo,now});
 const session={id:'cs_test_only',payment_status:'paid',currency:'usd',payment_intent:'pi_test_only',metadata:{commerce_version:'3',tax_quote_key:a.key,items:require('../lib/commerce.cjs').encodeItems(items)},amount_total:r.quote.total,amount_subtotal:r.quote.amount+r.quote.tax,total_details:{amount_shipping:499,amount_discount:0,amount_tax:0}};
 const stripe={checkout:{sessions:{listLineItems:async()=>({data:a.record.paymentLines.map(l=>({price:{unit_amount:l.price_data.unit_amount},quantity:l.quantity,currency:'usd'})),has_more:false})}}};
 const hydrated=await tax.hydrate(session,stripe,db);
 const sale=require('../lib/tax-ledger.cjs').apparelSale('TEST-ONLY',hydrated,{created:now()/1000});
 assert.equal(sale.taxesCollected,r.quote.tax);assert.equal(sale.grossMerchandise,5001);assert.equal(sale.exemptMerchandise,3000);assert.equal(sale.taxableMerchandise,2001);
 await assert.rejects(()=>tax.hydrate({...session,amount_total:1},stripe,db),/reconciliation/);
 await assert.rejects(()=>tax.hydrate({...session,total_details:{...session.total_details,amount_discount:1}},stripe,db),/reconciliation/);
});
test('local migration freezes accepted checkout quotes without connecting to production',async()=>{
 const pg=new PGlite();try{
  await pg.exec(fs.readFileSync('migrations/tax-v1.sql','utf8'));
  const db=createStore({}, {query:async(q,p)=>(await pg.query(q,p)).rows});
  await db.saveCheckoutQuote('test-only',{total:100});await db.saveCheckoutQuote('test-only',{total:100});
  await assert.rejects(()=>db.saveCheckoutQuote('test-only',{total:200}),/conflict/);
  assert.equal((await db.checkoutQuote('test-only')).total,100);
  const s=require('../lib/tax-engine.cjs').calculate({items:[{id:'p',category:'poster',unitAmount:3000,quantity:1}],shipping:0,address,
    geography:await geo(),now:now()});
  const sale=require('../lib/tax-ledger.cjs').wantedSale('TEST-ONLY',{quote:{taxCalculation:{snapshot:s}},payment:{intent:'pi_test_refund',total:s.total,at:new Date(now()).toISOString()}});
  await db.appendSale(sale);
  await db.appendSale({...sale,paidAt:'2026-10-01T16:00:00Z',orderDay:'2026-10-01'});
  assert.equal((await db.sale(sale.key)).paidAt,sale.paidAt);
  const a=require('../lib/tax-refund.cjs').adjustment(sale,[],{refundId:'re_test1',occurredAt:new Date(now()).toISOString(),lineAmounts:{p:1000},shipping:0,providerAmount:1070,customerCreditVerified:true});
  await db.recordRefund(a,[],'test-owner');await db.recordRefund(a,[],'test-owner');
  const b=require('../lib/tax-refund.cjs').adjustment(sale,[],{refundId:'re_test2',occurredAt:new Date(now()).toISOString(),lineAmounts:{p:1000},shipping:0,providerAmount:1070,customerCreditVerified:true});
  await assert.rejects(()=>db.recordRefund(b,[],'test-owner'),/refresh/);
  assert.equal((await db.saleAdjustments(sale.key)).length,1);
 }finally{await pg.close();}
});
test('actual checkout handler quotes, persists and creates only mocked Stripe sessions at accepted amount',async()=>{
 const calls=[],db=store(),stripe={customers:{create:async(params,options)=>{calls.push({kind:'customer',params,options});return {id:'cus_test'};}},checkout:{sessions:{create:async(params,options)=>{calls.push({kind:'session',params,options});return {id:'cs_test_only',url:'https://example.test/not-real-payment'};}}}};
 const handler=createCheckoutHandler({env,taxStore:db,now,resolveGeography:geo,stripeFactory:()=>stripe,fetchImpl:async()=>({status:200,ok:true,json:async()=>({code:200,result:{sync_product:{id:430964873,name:'Synthetic tee',is_ignored:false},sync_variants:[{id:123456,sync_product_id:430964873,is_ignored:false,availability_status:'active',synced:true,currency:'USD',retail_price:'30.00',name:'Synthetic tee / XL'}]}})})});
 const run=async body=>{const res={setHeader(){},status(n){this.code=n;return this;},json(v){this.body=v;return this;}};await handler({method:'POST',body},res);return res;};
 const input={items:[{id:430964873,variant_id:123456,quantity:2}],address,name:'Synthetic Buyer',email:'buyer@example.test'};
 const quoted=await run({...input,action:'quote'});assert.equal(quoted.code,200);assert.equal(quoted.body.quote.total,6000);assert.equal(calls.length,0);
 const paid=await run({...input,quote_token:quoted.body.token});assert.equal(paid.code,200);assert.equal(calls.length,2);
 assert.match(paid.body.measurement_event_id,/^lj_checkout_[a-f0-9]{64}$/);
 const repeated=await run({...input,quote_token:quoted.body.token});assert.equal(repeated.body.measurement_event_id,paid.body.measurement_event_id);
 assert.equal(calls[1].options.idempotencyKey,calls[3].options.idempotencyKey);
 assert.equal(quoted.body.measurement_event_id,undefined);
 const p=calls[1].params;assert.equal(p.allow_promotion_codes,false);assert.equal(p.automatic_tax.enabled,false);assert.equal(p.shipping_address_collection,undefined);
 assert.equal(p.line_items.reduce((n,l)=>n+l.quantity*l.price_data.unit_amount,0),6000);assert.equal(p.metadata.commerce_version,'3');
});
test('frozen tax checkout traverses mocked paid fulfillment and retains line basis without a real provider call',async()=>{
 const db=store(),r=await tax.calculate(items,499,null,address,env,{store:db,resolveGeography:geo,now});
 const accepted=await tax.accept({items,shipping:499,discount:null,destination:address,token:r.token,name:'Synthetic Buyer',email:'buyer@example.test',env,store:db,resolveGeography:geo,now});
 const session={id:'cs_test_only_pipeline',livemode:true,mode:'payment',payment_status:'paid',currency:'usd',payment_intent:'pi_test_only_pipeline',
  customer_details:{email:'buyer@example.test'},metadata:{store_id:'18032822',commerce_version:'3',items:require('../lib/commerce.cjs').encodeItems(items),tax_quote_key:accepted.key},
  amount_total:r.quote.total,amount_subtotal:r.quote.amount+r.quote.tax,total_details:{amount_shipping:499,amount_discount:0,amount_tax:0}};
 const stripe={checkout:{sessions:{retrieve:async()=>session,update:async()=>{},listLineItems:async()=>({has_more:false,data:accepted.record.paymentLines.map(l=>({price:{unit_amount:l.price_data.unit_amount},quantity:l.quantity,currency:'usd'}))})}}};
 let payload,paid;
 const result=await require('../lib/fulfillment.cjs').fulfillEvent({type:'checkout.session.completed',livemode:true,id:'evt_test_only',created:now()/1000,data:{object:session}},
  {stripe,taxStore:db,env:{VERCEL_ENV:'production',STRIPE_SECRET_KEY:'sk_live_SYNTHETIC_NOT_REAL',PRINTFUL_API_KEY:'SYNTHETIC_NOT_REAL'},logger:{info(){},error(){}},
   recordPaid:async input=>{paid=require('../lib/tax-ledger.cjs').apparelSale(input.reference,input.session,input.event);},recordLinked:async()=>{},
   fetchImpl:async(url,options)=>{if(options.method==='POST'){payload=JSON.parse(options.body);return {status:200,ok:true,json:async()=>({code:200,result:{id:123,store:'18032822',external_id:payload.external_id,status:'draft'}})};}return {status:404,ok:false};}});
 assert.equal(result.printful_order_id,123);assert.equal(payload.confirm,false);assert.equal(payload.retail_costs.tax,(r.quote.tax/100).toFixed(2));
 assert.deepEqual(payload.items.map(i=>i.quantity),items.map(i=>i.quantity));assert.equal(paid.taxesCollected,r.quote.tax);
 assert.equal(payload.recipient.address1,address.line1);
});
