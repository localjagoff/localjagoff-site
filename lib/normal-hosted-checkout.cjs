const {CommerceError}=require('./commerce.cjs');
const {assignments,classify}=require('./product-tax.cjs');
const shipping=require('./shipping-policy.cjs');
const POLICY='normal-hosted-approved-apparel-pa-only-v1';
const API_VERSION='2026-11-18.endive';
const enabled=env=>env.STRIPE_NORMAL_CHECKOUT_ENABLED==='true';
function apparel(items,taxAssignments=assignments){
  if(!items?.length||items.some(i=>!taxAssignments[i.id]||i.taxCategory&&i.taxCategory!==taxAssignments[i.id]||
    classify(taxAssignments[i.id]).status!=='PA_EXEMPT'))
    throw new CommerceError('Tax setup for this item must be verified before secure checkout. No payment was created.',503);
}
function metadata(items){
  apparel(items);
  const subtotal=items.reduce((n,i)=>n+i.unit_amount*i.quantity,0);
  return {checkout_ui:'normal_hosted',normal_policy:POLICY,stripe_api_version:API_VERSION,
    shipping_cents:String(shipping.shippingQuote(items,subtotal).amount),
    standard_shipping_cents:String(shipping.standardShippingCents(items))};
}
function paid(session,items){
  if(session.metadata?.normal_policy!==POLICY||session.metadata?.commerce_version!=='2'||
    session.metadata.shipping_rate_version!==shipping.SHIPPING_RATE_VERSION)
    throw new CommerceError('Normal checkout policy requires manual review',503);
  apparel(items);
  const subtotal=items.reduce((n,i)=>n+i.unit_amount*i.quantity,0),expected=shipping.shippingQuote(items,subtotal).amount;
  const details=session.total_details;
  if(session.automatic_tax?.enabled||details?.amount_tax!==0||details?.amount_shipping!==expected||
    String(expected)!==session.metadata.shipping_cents||
    String(shipping.standardShippingCents(items))!==session.metadata.standard_shipping_cents||
    !Number.isSafeInteger(details.amount_discount)||details.amount_discount<0||details.amount_discount>subtotal||
    session.amount_total!==subtotal-details.amount_discount+expected)
    throw new CommerceError('Normal checkout paid totals require manual review',503);
}
// Supplier costs are reviewed on an unconfirmed draft, never compared to the
// customer's fixed shipping charge as a condition of draft creation.
module.exports={POLICY,API_VERSION,enabled,apparel,metadata,paid};
