const rules=require('../tax-rules/pennsylvania.cjs');
const {gate}=require('./product-tax.cjs');
const {fail}=require('./wanted-policy.cjs');
const cents=n=>{if(!Number.isSafeInteger(n)||n<0||n>99999999)fail('Invalid money amount.');return n;};
function allocate(amount,weights) {
  cents(amount);weights.forEach(cents);
  const total=weights.reduce((a,b)=>a+b,0);
  if(!total){if(amount)fail('Cannot allocate charges to zero-value items.');return weights.map(()=>0);}
  const products=weights.map(w=>BigInt(amount)*BigInt(w));
  const result=products.map(p=>Number(p/BigInt(total)));
  const order=products.map((p,i)=>({i,r:p%BigInt(total)})).sort((a,b)=>a.r===b.r?a.i-b.i:a.r>b.r?-1:1);
  for(let i=0,left=amount-result.reduce((a,b)=>a+b,0);i<left;i++)result[order[i].i]++;
  return result;
}
function stateBracket(base) {
  cents(base);const fraction=base%100;
  return Math.floor(base/100)*6+[10,17,34,50,67,84,99].findIndex(limit=>fraction<=limit);
}
function localBracket(base,county) {
  cents(base);
  return county==='Allegheny'?Math.floor((base+49)/100):county==='Philadelphia'?Math.floor((base+24)/50):0;
}
function calculate({items,shipping=0,discount=null,address,geography,shippingBreakout=true,now=Date.now()}) {
  if(!Array.isArray(items)||!items.length||items.length>100)fail('Invalid tax items.');
  if(!address||address.country!=='US'||!require('./us-delivery.cjs').validState(address.state))fail('US destination required.');
  const lines=items.map((item,i)=>{
    const approved=gate(item.category,item.facts);if(!approved.allowed)fail(approved.error,409);
    if(!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>1000)fail('Invalid quantity.');
    return {id:item.id||String(i),category:item.category,facts:item.facts||{},status:approved.status,
      quantity:item.quantity,gross:cents(cents(item.unitAmount)*item.quantity),rule:approved.source};
  });
  if(new Set(lines.map(l=>l.id)).size!==lines.length)fail('Duplicate tax item identity.');
  const gross=cents(lines.reduce((s,l)=>s+l.gross,0));cents(shipping);
  let discounted=0;
  if(discount) {
    if(discount.documented!==true || !discount.description)fail('Coupon and items must be described on the invoice.',409);
    if(discount.type==='fixed')discounted=cents(discount.amount);
    else if(discount.type==='percent'){
      if(!Number.isInteger(discount.basisPoints)||discount.basisPoints<0||discount.basisPoints>10000)fail('Invalid discount.');
      discounted=Number((BigInt(gross)*BigInt(discount.basisPoints)+5000n)/10000n);
    } else fail('Invalid coupon type.');
    if(discounted>gross)fail('Coupon exceeds merchandise.');
  }
  const discounts=allocate(discounted,lines.map(l=>l.gross));
  lines.forEach((l,i)=>{l.discount=discounts[i];l.net=l.gross-l.discount;});
  const shippingAmounts=allocate(shipping,lines.map(l=>l.net));
  lines.forEach((l,i)=>l.shipping=shippingAmounts[i]);
  const taxable=lines.filter(l=>l.status==='PA_TAXABLE').reduce((s,l)=>s+l.net,0);
  const exempt=gross-discounted-taxable;
  const taxableShipping=shippingBreakout?lines.filter(l=>l.status==='PA_TAXABLE').reduce((s,l)=>s+l.shipping,0):taxable?shipping:0;
  let stateTax=0,localTax=0,reason='NON_PA_NO_TAX',county=null;
  if(address.state==='PA') {
    if(taxable+taxableShipping>0 && (!geography || geography.state!=='PA' ||
      geography.confidence!=='MATCHED_ADDRESS' || !geography.county))
      fail('County could not be verified from the full address. No order was placed.',409);
    county=geography?.county||null;reason='PA_PRODUCT_SPECIFIC';
    stateTax=stateBracket(taxable+taxableShipping);localTax=localBracket(taxable+taxableShipping,county);
  }
  return {engine:'local-jagoff-pa',version:rules.version,createdAt:new Date(now).toISOString(),
    destination:{state:address.state,postal_code:address.postal_code,county},geography:geography||null,
    lines,gross,discounts:discounted,discount,merchandise:gross-discounted,taxable,exempt,shipping,taxableShipping,
    stateTax,localTax,tax:stateTax+localTax,total:gross-discounted+shipping+stateTax+localTax,
    reason,shippingBreakout,sources:structuredClone(rules.sources)};
}
// Accounting proposal only. Posting requires proof that the customer received the tax credit/refund.
function refund(snapshot,{lineAmounts={},shipping=0}) {
  cents(shipping);if(shipping>snapshot.shipping)fail('Refund exceeds shipping.');
  let merchandise=0,taxable=0;
  for(const [id,amount] of Object.entries(lineAmounts)) {
    cents(amount);const line=snapshot.lines.find(l=>l.id===id);
    if(!line||amount>line.net)fail('Refund exceeds original line.');
    merchandise+=amount;if(line.status==='PA_TAXABLE')taxable+=amount;
  }
  const returnedShipping=allocate(shipping,[snapshot.taxableShipping,snapshot.shipping-snapshot.taxableShipping])[0];
  const remainingBase=snapshot.taxable+snapshot.taxableShipping-taxable-returnedShipping;
  const stateTax=snapshot.stateTax? snapshot.stateTax-stateBracket(remainingBase):0;
  const localTax=snapshot.localTax? snapshot.localTax-localBracket(remainingBase,snapshot.destination.county):0;
  return {merchandise,shipping,taxable,stateTax,localTax,tax:stateTax+localTax,total:merchandise+shipping+stateTax+localTax,
    ruleVersion:snapshot.version,requiresCustomerCreditEvidence:true};
}
module.exports={calculate,allocate,stateBracket,localBracket,refund};
