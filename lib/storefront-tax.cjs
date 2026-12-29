const crypto=require('node:crypto');
const engine=require('./tax-engine.cjs');
const signed=require('./wanted-tax.cjs');
const {CommerceError}=require('./commerce.cjs');
function address(value){
  const a=Object.fromEntries(['line1','line2','city','state','postal_code','country'].map(k=>[k,String(value?.[k]||'').trim()]));
  if(!a.line1||!a.city||!require('./us-delivery.cjs').validState(a.state)||a.country!=='US'||!/^\d{5}(-\d{4})?$/.test(a.postal_code)||Object.values(a).some(v=>v.length>200))
    throw new CommerceError('Enter a complete US delivery address before reviewing your total.');
  return a;
}
const cartIdentity=items=>crypto.createHash('sha256').update(JSON.stringify(items.map(i=>[i.id,i.variant_id,i.quantity,i.unit_amount,i.taxCategory]))).digest('hex');
async function calculate(items,shipping,discount,destination,env,{store,resolveGeography=require('./tax-geography.cjs').resolve,now=Date.now}={}){
  const a=address(destination);
  const taxable=items.some(i=>require('./product-tax.cjs').gate(i.taxCategory).status==='PA_TAXABLE');
  const geo=taxable&&a.state==='PA'?await resolveGeography(a):null;
  const snapshot=engine.calculate({items:items.map(i=>({id:String(i.variant_id),category:i.taxCategory,unitAmount:i.unit_amount,quantity:i.quantity})),shipping,discount,address:a,geography:geo,now:now()});
  const quote={format:'storefront',size:cartIdentity(items),amount:snapshot.merchandise,shipping,tax:snapshot.tax,total:snapshot.total,currency:'usd',
    createdAt:snapshot.createdAt,expiresAt:new Date(now()+30*60000).toISOString(),
    taxCalculation:{engine:snapshot.engine,version:snapshot.version,snapshot}};
  return {quote,token:signed.sign(quote,a,env)};
}
function paymentLines(items,snapshot){
  const lines=[];
  items.forEach((item,index)=>{
    const net=snapshot.lines[index].net,q=item.quantity,low=Math.floor(net/q),extra=net%q;
    for(const [amount,quantity] of [[low,q-extra],[low+1,extra]]) if(quantity)lines.push({price_data:{currency:'usd',unit_amount:amount,
      product_data:{name:item.name||'Local Jagoff item',description:item.variant_name||'Selected item'}},quantity});
  });
  if(snapshot.tax)lines.push({price_data:{currency:'usd',unit_amount:snapshot.tax,product_data:{name:'PA sales tax (state and applicable local tax)'}},quantity:1});
  return lines;
}
async function accept({items,shipping,discount,destination,token,name,email,env,store,resolveGeography,now=Date.now}){
  const a=address(destination),quoted=signed.verify(token,'storefront',cartIdentity(items),a,env,now);
  const fresh=(await calculate(items,shipping,discount,a,env,{store,resolveGeography,now})).quote;
  const old=quoted.taxCalculation.snapshot,current=fresh.taxCalculation.snapshot;
  if(quoted.total!==fresh.total||quoted.shipping!==shipping||JSON.stringify(old.lines)!==JSON.stringify(current.lines)||
    old.version!==current.version||old.discounts!==current.discounts||old.tax!==current.tax)
    throw new CommerceError('Your total changed. Review a fresh quote before paying.',409);
  if(typeof name!=='string'||!name.trim()||name.length>200||typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email)||email.length>254)
    throw new CommerceError('Enter your name and email.');
  const key=crypto.createHash('sha256').update(token+'\n'+name.trim()+'\n'+email.trim()).digest('hex');
  const record={quote:quoted,address:a,name:name.trim(),email:email.trim(),items,paymentLines:paymentLines(items,old)};
  await store.saveCheckoutQuote(key,record);
  return {key,record};
}
async function hydrate(session,stripe,store){
  const r=await store.checkoutQuote(session.metadata?.tax_quote_key);
  const s=r?.quote?.taxCalculation?.snapshot;
  if(r && session.metadata?.items!==require('./commerce.cjs').encodeItems(r.items))throw new CommerceError('Paid product identity mismatch',503);
  if(!r||!s||session.amount_total!==r.quote.total||session.amount_subtotal!==r.quote.amount+r.quote.tax||
    session.total_details?.amount_shipping!==r.quote.shipping||session.total_details?.amount_discount||session.total_details?.amount_tax)
    throw new CommerceError('Paid tax quote requires manual reconciliation',503);
  const lines=await stripe.checkout.sessions.listLineItems(session.id,{limit:100});
  const signatures=a=>a.map(l=>`${l.unit}:${l.quantity}`).sort().join('|');
  if(lines.has_more||lines.data.some(l=>l.currency!=='usd')||signatures(lines.data.map(l=>({unit:l.price?.unit_amount,quantity:l.quantity})))!==signatures(r.paymentLines.map(l=>({unit:l.price_data.unit_amount,quantity:l.quantity}))))
    throw new CommerceError('Paid quote line mismatch',503);
  return {...session,localTaxQuote:r,shipping_details:{name:r.name,address:r.address},collected_information:undefined,
    amount_subtotal:s.gross,total_details:{amount_shipping:s.shipping,amount_discount:s.discounts,amount_tax:s.tax}};
}
module.exports={address,calculate,accept,paymentLines,hydrate,cartIdentity};
