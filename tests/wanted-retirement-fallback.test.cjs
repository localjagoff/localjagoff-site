const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {runCommunications}=require('../lib/communications-runner.cjs');
const {deliver}=require('../lib/communications-queue.cjs');
const {createCheckoutHandler}=require('../api/create-checkout-session.js');
test('retired source cannot restart Wanted work under historic true flag in fast or fallback ticks',async()=>{
 for(const mode of ['fast','fallback'])for(const flag of ['true','false',undefined]){
  let retailClaims=0;
  const result=await runCommunications({mode,env:{VERCEL_ENV:'production',COMMUNICATIONS_ENABLED:'true',CUSTOMER_EMAIL_ENABLED:'true',WANTED_ENABLED:flag},
   storeFactory:()=>({claimReconciliation:async()=>{retailClaims++;return null;}}),dispatch:async()=>({outcome:'no_due_job'}),
   wantedFactory:()=>assert.fail('Historic Wanted runner must never initialize'),stripeFactory:()=>assert.fail('No Stripe transport')});
  assert.equal(result.outcome,'no_due_order');assert.equal(retailClaims,1);
 }
});
test('fallback keeps all old Wanted mail held while retaining ordinary dispatch code',async()=>{
 for(const kind of ['wanted_reminder_customer','wanted_proof_ready_customer','wanted_paid_owner']){
  const held=[],job={kind,key:'SYNTHETIC_ONLY'};
  const result=await deliver({claim:async()=>job,finish:async(...args)=>held.push(args)},
   {env:{VERCEL_ENV:'production',COMMUNICATIONS_ENABLED:'true',CUSTOMER_EMAIL_ENABLED:'true',WANTED_ENABLED:'true'},send:async()=>assert.fail('No mail transport')});
  assert.equal(result.outcome,'retired_custom_order_manual_review');assert.equal(held[0][1],'held');
 }
 assert.match(fs.readFileSync(require.resolve('../lib/communications-queue.cjs'),'utf8'),/await send\(/);
});
test('historic flags cannot reopen shared checkout intake before providers',async()=>{
 for(const normal of ['true','false'])for(const value of ['',null,'SYNTHETIC_ONLY']){
  const h=createCheckoutHandler({env:{WANTED_ENABLED:'true',STRIPE_NORMAL_CHECKOUT_ENABLED:normal},stripeFactory:()=>assert.fail('No Stripe initialization'),fetchImpl:()=>assert.fail('No supplier request')});
  const r={setHeader(){},status(s){this.code=s;return this;},json(){}};
  await h({method:'POST',body:{wanted_order_id:value}},r);assert.equal(r.code,410);
 }
});
test('a recovery package must retain retirement sources rather than restoring the legacy service',()=>{
 assert.equal(fs.existsSync('lib/wanted-service.cjs'),false);assert.equal(fs.existsSync('lib/wanted-payment.cjs'),false);
 assert.equal(fs.existsSync('pages/wanted/index.js'),false);assert.equal(fs.existsSync('components/WantedFeature.js'),false);
 const runner=fs.readFileSync(require.resolve('../lib/communications-runner.cjs'),'utf8');assert.doesNotMatch(runner,/wantedFactory|\.runDue\(/);
});
