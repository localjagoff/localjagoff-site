const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createCheckoutHandler}=require('../api/create-checkout-session.js'),normal=require('../lib/normal-hosted-checkout.cjs');
const fulfillment=require('../lib/fulfillment.cjs');
const env={COMMERCE_ENV:'preview',SITE_URL:'http://localhost:3053',STRIPE_SECRET_KEY:'sk_test_fixture',PRINTFUL_API_KEY:'fixture',
 PA_TAX_ENABLED:'true',STRIPE_NORMAL_CHECKOUT_ENABLED:'true'};
const cart={items:[{id:428821578,variant_id:5272520412,quantity:1,price:.01}],address:{country:'US',state:'PR'}};
function fixture(price='55.00',overrides={}){
 const calls=[],stripe={tax:new Proxy({},{get(){assert.fail('No Stripe Tax calls');}}),checkout:{sessions:{create:async p=>{calls.push(p);return{id:'cs_test_NORMAL',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_NORMAL'};}}},
  promotionCodes:{list:async()=>({data:[{id:'promo_fixture',active:true,coupon:{valid:true,percent_off:10}}]})}};
 const handler=createCheckoutHandler({env:{...env,...overrides},stripeFactory:()=>stripe,
  taxStore:new Proxy({},{get(){assert.fail('No local-address tax quote workflow');}}),fetchImpl:async()=>({ok:true,status:200,json:async()=>({result:{sync_product:{id:428821578,name:'Synthetic hoodie',is_ignored:false},sync_variants:[{
  id:5272520412,sync_product_id:428821578,synced:true,is_ignored:false,availability_status:'active',currency:'USD',retail_price:price,name:'XL'}]}})})});
 const run=async(body=cart)=>{const r={status(c){this.code=c;return this;},setHeader(){},json(v){this.body=v;return this;}};await handler({method:'POST',headers:{origin:env.SITE_URL},body},r);return r;};
 return{calls,run,stripe};
}
function paidSession(params,state='OH',discount=0){
 const amount=params.line_items.reduce((n,l)=>n+l.price_data.unit_amount*l.quantity,0),shipping=params.shipping_options[0].shipping_rate_data.fixed_amount.amount;
 return {id:'cs_live_SYNTHETIC_ONLY',livemode:true,mode:'payment',status:'complete',payment_status:'paid',payment_intent:'pi_SYNTHETIC_ONLY',currency:'usd',
  metadata:params.metadata,amount_subtotal:amount,amount_total:amount-discount+shipping,automatic_tax:params.automatic_tax,
  total_details:{amount_discount:discount,amount_tax:0,amount_shipping:shipping},
  shipping_details:{name:'Synthetic Buyer',address:{line1:'100 Synthetic Street',city:'Synthetic City',state,country:'US',postal_code:'44113'}},
  customer_details:{email:'qa@example.test',address:{line1:'999 Billing Only',city:'Billing City',state:'NY',country:'US',postal_code:'10001'}}};
}
test('normal mode goes directly to hosted shipping/payment; rejects cart address and all local UI substitutions',async()=>{
 const f=fixture('55.00',{STRIPE_HOSTED_CHECKOUT_ENABLED:'true',STRIPE_EMBEDDED_CHECKOUT_ENABLED:'true',STRIPE_SIGNED_EMBEDDED_CHECKOUT_ENABLED:'true'});
 const r=await f.run();assert.equal(r.code,200);assert.equal(r.body.url,'https://checkout.stripe.com/c/pay/cs_test_NORMAL');
 assert.equal(r.body.requires_address,undefined);assert.equal(r.body.requires_signed_embedded,undefined);
 const p=f.calls[0];assert.equal(p.ui_mode,'hosted_page');assert.equal(p.payment_method_types,undefined);
 assert.deepEqual(p.allowed_payment_method_types,['card']);assert.equal(p.metadata.stripe_api_version,normal.API_VERSION);
 assert.deepEqual(p.shipping_address_collection,{allowed_countries:['US']});
 assert.equal(p.customer,undefined);assert.equal(p.payment_intent_data,undefined);assert.equal(p.permissions,undefined);
 assert.equal(p.automatic_tax.enabled,false);assert.equal(p.line_items[0].price_data.unit_amount,5500);
 assert.equal(p.metadata.checkout_ui,'normal_hosted');assert.equal(p.metadata.commerce_version,'2');
 assert.equal(p.shipping_options[0].shipping_rate_data.fixed_amount.amount,879);assert.equal(p.cancel_url,env.SITE_URL+'/cart');
 assert.equal(p.success_url,env.SITE_URL+'/success');assert.equal(p.allow_promotion_codes,true);
});
test('actual client follows Stripe URL without review, embedded, draft or cart-address navigation',async()=>{
 const f=fixture(),r=await f.run();const s=fs.readFileSync(require.resolve('../lib/checkout.js'),'utf8').replace(/^import .*;\r?\n/,'').replace('export async function','async function');
 const ctx={fetch:async()=>({json:async()=>r.body}),getTracker:()=>null,dispatchCheckout:async()=>{},console,alert:()=>assert.fail('No alert'),
  sessionStorage:{setItem(){assert.fail('No local checkout draft');}},window:{location:{href:''},setTimeout}};
 vm.createContext(ctx);vm.runInContext(s,ctx);await ctx.startCheckout(cart.items);assert.equal(ctx.window.location.href,r.body.url);
 const page=fs.readFileSync(require.resolve('../pages/cart.js'),'utf8');assert.doesNotMatch(page,/CartHostedDelivery|Street address|quote_token/);
});
test('fixed item-based rates and exact $60 pre-promo boundary are preserved',async()=>{
 for(const [price,shipping] of [['55.00',879],['59.99',879],['60.00',0],['60.01',0],['62.00',0]]){
 const f=fixture(price),r=await f.run({...cart,coupon:'SAVE'});assert.equal(r.code,200);assert.equal(r.body.shipping_amount,shipping);
 const p=f.calls[0];assert.deepEqual(p.discounts,[{promotion_code:'promo_fixture'}]);
 normal.paid(paidSession(p,'PA',600),[{id:428821578,variant_id:5272520412,quantity:1,unit_amount:Math.round(Number(price)*100)}]);}
});
test('PA ordinary apparel policy is explicit; taxable and unknown future items are blocked, not zeroed',()=>{
 normal.apparel([{id:428821578,taxCategory:'hoodie'}]);
 for(const category of ['mug','PA_TAXABLE','unknown'])assert.throws(()=>normal.apparel([{id:999,taxCategory:category}],{999:category}),/Tax setup/);
 assert.throws(()=>normal.apparel([{id:428821578,taxCategory:'mug'}]),/Tax setup/);
});
// Test-only transport: all Stripe and Printful objects/calls below are synthetic.
// The retained public interface is fulfillEvent; no private payload helper is required.
function draftFixture(input){
 const session=structuredClone(input),posts=[],orders=new Map(),saved=[],linked=[];
 const stripe={checkout:{sessions:{retrieve:async()=>structuredClone(session),
  listLineItems:async()=>({has_more:false,data:JSON.parse(session.metadata.items).map(i=>({currency:'usd',quantity:i[2],price:{unit_amount:i[3]}}))}),
  update:async(id,p)=>{assert.equal(id,session.id);Object.assign(session.metadata,p.metadata);}}}};
 const fetchImpl=async(url,o)=>{
  const u=new URL(url);assert.equal(u.hostname,'api.printful.com');assert.equal(u.searchParams.get('store_id'),String(require('../lib/commerce-policy.cjs').STORE_ID));
  if(o.method==='GET'){
   const order=orders.get(decodeURIComponent(u.pathname.split('/orders/@')[1]));
   return{ok:!!order,status:order?200:404,json:async()=>({result:order})};
  }
  assert.equal(o.method,'POST');assert.equal(u.pathname,'/orders');assert.equal(u.searchParams.get('confirm'),'false');
  const p=JSON.parse(o.body);assert.equal(p.confirm,false);assert.equal(u.searchParams.get('update_existing'),'false');posts.push(p);
  const order={...p,id:101,store:Number(require('../lib/commerce-policy.cjs').STORE_ID),status:'draft'};orders.set(p.external_id,order);
  return{ok:true,status:200,json:async()=>({result:order})};
 };
 const run=()=>fulfillment.fulfillEvent({id:'evt_SYNTHETIC_ONLY',type:'checkout.session.completed',livemode:true,data:{object:{id:session.id}}},
  {stripe,fetchImpl,env:{STRIPE_SECRET_KEY:'sk_live_fixture_NOT_A_KEY',PRINTFUL_API_KEY:'SYNTHETIC_ONLY',VERCEL_ENV:'production'},
   logger:{info(){},error(){}},recordPaid:async p=>saved.push(p),recordLinked:async p=>linked.push(p),sendEmail:async()=>assert.fail('No email transport')});
 return{run,posts,orders,saved,linked};
}
test('ordinary and postal-region addresses are not rejected by a hardcoded state list',async()=>{
 const f=fixture();await f.run();
 const states='AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR GU AS MP VI AA AE AP FM MH PW'.split(' ');
 for(const state of states){
 const s=paidSession(f.calls[0],state),d=draftFixture(s);await d.run();await d.run();
 assert.equal(d.posts.length,1);assert.equal(d.orders.size,1);assert.equal(d.posts[0].recipient.state_code,state);
 assert.equal(d.posts[0].items[0].sync_variant_id,5272520412);assert.equal(d.posts[0].retail_costs.shipping,'8.79');
 assert.equal(d.posts[0].recipient.address1,'100 Synthetic Street');assert.equal(d.posts[0].retail_costs.subtotal,'55.00');assert.equal(d.posts[0].retail_costs.tax,'0.00');
 assert.equal(d.linked.length,2);assert.ok(d.saved.length>=1);}
});
test('paid amount, shipping and unexpected tax fail closed; old untagged v2 sessions remain compatible',async()=>{
 const f=fixture();await f.run();const p=f.calls[0],s=paidSession(p),items=[{id:428821578,variant_id:5272520412,quantity:1,unit_amount:5500}];
 normal.paid(s,items);
 for(const changed of [{...s,amount_total:1},{...s,total_details:{...s.total_details,amount_shipping:0}},
  {...s,total_details:{...s.total_details,amount_tax:100}},{...s,automatic_tax:{enabled:true}}]){
  assert.throws(()=>normal.paid(changed,items),/manual review/);const d=draftFixture(changed);await assert.rejects(d.run());assert.equal(d.posts.length,0);}
 const old={...s,metadata:{...s.metadata}};delete old.metadata.checkout_ui;delete old.metadata.normal_policy;
 const d=draftFixture(old);await d.run();await d.run();assert.equal(d.posts.length,1);assert.equal(d.posts[0].items[0].quantity,1);
});
test('native live fulfillment guard still skips real test events without provider or email execution',async()=>{
 const result=await fulfillment.fulfillEvent({livemode:false,type:'checkout.session.completed',data:{object:{id:'cs_test_SYNTHETIC'}}},{stripe:{},env,
  fetchImpl:()=>assert.fail('No real provider'),sendEmail:()=>assert.fail('No real email'),logger:{info(){}}});
 assert.deepEqual(result,{received:true,skipped:'test_mode_no_printful'});
});
module.exports={fixture,paidSession};

test('McCarthy tee • every approved size reaches hosted checkout and a single unconfirmed Printful draft on replay',async()=>{
const id=511060909, title='Fire Mike McCarthy T-Shirt';
const record={sync_product:{id,name:title,is_ignored:false},sync_variants:['S','M','L','XL','2XL','3XL','4XL','5XL'].map((size,i)=>({
 id:5730065143+i,name:title+' / '+size,color:'Black',size,is_ignored:false,synced:true,sync_product_id:id,availability_status:'active',currency:'USD',retail_price:[25,25,25,25,27,29,31,33][i].toFixed(2)
}))};

 for (const v of record.sync_variants) {
  let params;
  const handler=createCheckoutHandler({env, stripeFactory:()=>({checkout:{sessions:{create:async p=>{params=p; return {id:'cs_test_SATIRE',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_SATIRE'};}}}}),
   fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');assert.equal(url,'https://api.printful.com/sync/products/511060909?store_id=18032822');return Response.json({result:record})}});
  const res={status(c){this.code=c;return this},setHeader(){},json(value){this.body=value}};
  await handler({method:'POST',headers:{origin:env.SITE_URL},body:{items:[{id,variant_id:v.id,quantity:1,price:.01}]}},res);
  assert.equal(res.code,200);assert.equal(params.ui_mode,'hosted_page');
  assert.equal(params.line_items[0].price_data.unit_amount,Number(v.retail_price)*100);
  assert.equal(params.shipping_options[0].shipping_rate_data.fixed_amount.amount,495);
  const draft=draftFixture(paidSession(params,'PA'));await draft.run();await draft.run();
  assert.equal(draft.posts.length,1);assert.equal(draft.posts[0].items[0].sync_variant_id,v.id);
  assert.equal(draft.posts[0].items[0].retail_price,v.retail_price);assert.equal(draft.posts[0].confirm,false);
 }
});

for(const [id,title,prices] of [
 [513733610,'McCarthy Uses Hunts Ketchup',[25,25,25,25,27,29,31,33]],
 [513735458,'Mike McCarthy is a Fat Bitch - T shirt',[18,18,18,18,21,24,27,30]],
 [513716664,'Allar Power T-Shirt',[25,25,25,25,27,29,31,33]]
])test(title+' • every approved size reaches hosted checkout and a single unconfirmed Printful draft on replay',async()=>{

const record={sync_product:{id,name:title,is_ignored:false},sync_variants:['S','M','L','XL','2XL','3XL','4XL','5XL'].map((size,i)=>({
 id:8800000001+i,name:title+' / '+size,color:'Black',size,is_ignored:false,synced:true,sync_product_id:id,availability_status:'active',currency:'USD',retail_price:prices[i].toFixed(2)
}))};

 for (const v of record.sync_variants) {
  let params;
  const handler=createCheckoutHandler({env, stripeFactory:()=>({checkout:{sessions:{create:async p=>{params=p; return {id:'cs_test_SATIRE',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_SATIRE'};}}}}),
   fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');assert.equal(url,'https://api.printful.com/sync/products/'+id+'?store_id=18032822');return Response.json({result:record})}});
  const res={status(c){this.code=c;return this},setHeader(){},json(value){this.body=value}};
  await handler({method:'POST',headers:{origin:env.SITE_URL},body:{items:[{id,variant_id:v.id,quantity:1,price:.01}]}},res);
  assert.equal(res.code,200);assert.equal(params.ui_mode,'hosted_page');
  assert.equal(params.line_items[0].price_data.unit_amount,Number(v.retail_price)*100);
  assert.equal(params.shipping_options[0].shipping_rate_data.fixed_amount.amount,495);
  const draft=draftFixture(paidSession(params,'PA'));await draft.run();await draft.run();
  assert.equal(draft.posts.length,1);assert.equal(draft.posts[0].items[0].sync_variant_id,v.id);
  assert.equal(draft.posts[0].items[0].retail_price,v.retail_price);assert.equal(draft.posts[0].confirm,false);
 }
});
