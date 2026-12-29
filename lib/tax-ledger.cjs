const crypto=require('node:crypto');
const {assignments,classify}=require('./product-tax.cjs');
const {fail}=require('./wanted-policy.cjs');
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const fingerprint=value=>crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const orderDay=value=>{
  const date=new Date(value);if(!Number.isFinite(date.getTime()))fail('Invalid ledger date.');
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');
};
function wantedSale(id,state) {
  const s=state.quote.taxCalculation?.snapshot;if(!s||!state.payment||state.payment.total!==s.total)fail('Paid tax snapshot mismatch.',409);
  if(s.destination.state!=='PA')return null;
  return {key:`sale/${state.payment.intent}`,orderId:id,paymentId:state.payment.intent,paidAt:state.payment.at,
    orderDay:orderDay(state.payment.at),state:s.destination.state,postalCode:s.destination.postal_code,county:s.destination.county,
    grossMerchandise:s.gross,taxableMerchandise:s.taxable,exemptMerchandise:s.exempt,
    shipping:s.shipping,taxableShipping:s.taxableShipping,discounts:s.discounts,
    netSales:s.merchandise+s.shipping,taxesCollected:s.tax,stateTax:s.stateTax,localTax:s.localTax,
    orderTotal:s.total,ruleVersion:s.version,snapshot:s};
}
function apparelSale(reference,session,event) {
  if(session.metadata?.commerce_version==='3') {
    const q=session.localTaxQuote?.quote,s=q?.taxCalculation?.snapshot;
    if(!s||session.payment_status!=='paid'||session.amount_total!==q.total||session.currency!=='usd'||!Number.isSafeInteger(event?.created))fail('Paid authoritative tax snapshot required.');
    const intent=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||session.id;
    return wantedSale(reference,{quote:q,payment:{intent,total:session.amount_total,at:new Date(event.created*1000).toISOString()}});
  }
  if(session.payment_status!=='paid'||session.currency!=='usd')fail('Paid ledger identity incomplete.');
  const address=(session.collected_information?.shipping_details||session.shipping_details)?.address;
  if(address?.state!=='PA')return null;
  const encoded=JSON.parse(session.metadata.items);
  if(session.metadata.commerce_version!=='2'||!Array.isArray(encoded))fail('Historical ledger requires manual import.');
  let gross=0;const categories=[];
  for(const [id,,quantity,amount] of encoded){
    const category=assignments[id];if(classify(category).status!=='PA_EXEMPT')fail('Existing checkout is apparel-only; tax review required.');
    if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(amount)||amount<0)fail('Ledger line invalid.');
    gross+=quantity*amount;categories.push(category);
  }
  const discounts=session.total_details?.amount_discount??0,shipping=session.shipping_cost?.amount_total??session.total_details?.amount_shipping??0;
  if(![gross,discounts,shipping,session.amount_total].every(Number.isSafeInteger)||session.total_details?.amount_tax)
    fail('Apparel ledger totals require manual review.');
  if(session.amount_total!==gross-discounts+shipping)fail('Apparel ledger totals mismatch.');
  if(!Number.isSafeInteger(event?.created)||event.created<=0)fail('Verified payment event timestamp required.');
  const paidAt=new Date(event.created*1000).toISOString();
  return {key:`sale/${typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||session.id}`,
    orderId:reference,paymentId:typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||session.id,
    paidAt,orderDay:orderDay(paidAt),state:address.state,postalCode:address.postal_code,grossMerchandise:gross,
    taxableMerchandise:0,exemptMerchandise:gross-discounts,shipping,taxableShipping:0,discounts,
    netSales:gross-discounts+shipping,taxesCollected:0,stateTax:0,localTax:0,orderTotal:session.amount_total,ruleVersion:require('../tax-rules/pennsylvania.cjs').version,
    notes:'Verified payment event time used as paid date; no customer tax or checkout changes.'};
}
function summary(sales,adjustments=[]){
  const out={grossSales:0,discounts:0,exemptSales:0,taxableSales:0,shipping:0,taxableShipping:0,stateTax:0,alleghenyTax:0,philadelphiaTax:0,
    refunds:0,taxAdjustments:0};
  for(const s of sales.filter(s=>s.state==='PA')){out.grossSales+=s.grossMerchandise;out.discounts+=s.discounts||0;out.exemptSales+=s.exemptMerchandise;out.taxableSales+=s.taxableMerchandise;
    out.shipping+=s.shipping;out.taxableShipping+=s.taxableShipping;
    out.stateTax+=s.stateTax;if(s.county==='Allegheny')out.alleghenyTax+=s.localTax;if(s.county==='Philadelphia')out.philadelphiaTax+=s.localTax;
  }
  adjustments=adjustments.filter(a=>a.state==='PA');
  for(const a of adjustments){out.refunds+=a.total;out.taxAdjustments+=a.tax;}
  out.netTax=out.stateTax+out.alleghenyTax+out.philadelphiaTax-out.taxAdjustments;
  out.netTaxableSales=out.taxableSales-adjustments.reduce((sum,a)=>sum+(a.taxableMerchandise||0),0);
  out.netExemptSales=out.exemptSales-adjustments.reduce((sum,a)=>sum+(a.exemptMerchandise||0),0);
  return out;
}
module.exports={fingerprint,orderDay,wantedSale,apparelSale,summary};
