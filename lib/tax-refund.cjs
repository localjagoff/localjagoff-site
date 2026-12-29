const {refund}=require('./tax-engine.cjs');
const {fail}=require('./wanted-policy.cjs');
function adjustment(sale,previous,{refundId,occurredAt,lineAmounts={},shipping=0,customerCreditVerified,providerAmount}){
  if(!sale.snapshot||typeof refundId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(refundId)||customerCreditVerified!==true)
    fail('Verified customer credit and original tax snapshot required.',409);
  const key=`refund/${sale.paymentId}/${refundId}`;
  if(previous.some(r=>r.key===key))return previous.find(r=>r.key===key);
  const cumulative={};let shippingTotal=shipping;
  for(const r of previous){if(r.saleKey!==sale.key)fail('Refund sale mismatch.');shippingTotal+=r.shipping;for(const [id,value] of Object.entries(r.lineAmounts||{}))cumulative[id]=(cumulative[id]||0)+value;}
  for(const [id,value] of Object.entries(lineAmounts)){if(!Number.isSafeInteger(value)||value<0)fail('Invalid refund amount.');cumulative[id]=(cumulative[id]||0)+value;}
  const total=refund(sale.snapshot,{lineAmounts:cumulative,shipping:shippingTotal});
  const already=previous.reduce((sum,r)=>({tax:sum.tax+r.tax,state:sum.state+r.stateTax,local:sum.local+r.localTax}),{tax:0,state:0,local:0});
  const tax=total.tax-already.tax,merchandise=Object.values(lineAmounts).reduce((a,b)=>a+b,0);
  if(tax<0||providerAmount!==merchandise+shipping+tax)fail('Refund amount must match the verified customer credit including tax.',409);
  if(!Number.isFinite(Date.parse(occurredAt)))fail('Invalid provider refund timestamp.');
  return {key,saleKey:sale.key,occurredAt,lineAmounts,shipping,merchandise,tax,stateTax:total.stateTax-already.state,
    state:sale.state,taxableMerchandise:Object.entries(lineAmounts).filter(([id])=>sale.snapshot.lines.find(l=>l.id===id).status==='PA_TAXABLE').reduce((sum,[,value])=>sum+value,0),
    exemptMerchandise:Object.entries(lineAmounts).filter(([id])=>sale.snapshot.lines.find(l=>l.id===id).status==='PA_EXEMPT').reduce((sum,[,value])=>sum+value,0),
    localTax:total.localTax-already.local,total:providerAmount,customerCreditVerified:true,ruleVersion:sale.ruleVersion};
}
module.exports={adjustment};
