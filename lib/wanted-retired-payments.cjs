const {fail} = require('./wanted-policy.cjs');
const {STORE_ID} = require('./commerce-policy.cjs');
const {assertCheckoutEnvironment} = require('./commerce.cjs');
const {createStore} = require('./wanted-store.cjs');
const {isProduction} = require('./deployment.cjs');
const {authorizedTotal} = require('./wanted-tax.cjs');
const objectId = value => typeof value === 'string' ? value : value?.id;

// Settlement-only backward compatibility for signed events on previously recorded orders.
// No new Stripe session, payment method, charge, refund, Printful order, upload, or email.
function createLegacyReceiver({env = process.env,store,now=Date.now}={}) {
  const iso = () => new Date(now()).toISOString();
  const db = () => store || (store = createStore(env));
  const environmentMatches = obj => obj.livemode === /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '');
  const save = (row,state) => db().save(row,{...state,nextActionAt:null});
  async function hold(row, reason) {
    await save(row,{...row.state,manualReview:reason});
    return {outcome:'wanted_manual_review',reason};
  }
  function verifyIntent(row, pi) {
    const s=row.state,a=s.chargeAttempt,q=s.quote;
    if (!a || pi.metadata?.wanted_attempt!==a.id || pi.metadata?.wanted_order_id!==row.id ||
      pi.metadata?.store_id!==STORE_ID || pi.metadata?.order_kind!=='wanted' ||
      pi.metadata?.proof_version!==String(a.version) || a.version!==s.proofs?.at(-1)?.version || s.approvalIntent?.version!==a.version ||
      objectId(pi.customer)!==s.savedPayment?.customer || !environmentMatches(pi) ||
      pi.currency!=='usd' || pi.amount!==authorizedTotal(q) || pi.amount!==s.policyConsent.total ||
      (!q.taxCalculation?.id || pi.metadata?.tax_calculation!==q.taxCalculation.id ||
        pi.metadata?.authorized_total!==String(s.policyConsent.total)) ||
      (a.intent && a.intent!==pi.id)) fail('Payment does not match this approved proof and total.',409);
  }
  async function recordTax(row) {
    const calculation=row.state.quote.taxCalculation;
    if(calculation?.engine==='local-jagoff-pa')return row;
    return hold(row,'legacy_stripe_tax_quote_requires_manual_reconciliation');
  }
  async function settle(row, pi) {
    verifyIntent(row,pi);
    if (row.state.payment?.intent===pi.id) return {outcome:'wanted_duplicate_suppressed'};
    if (row.state.status!=='approved_payment_pending') fail('Payment state requires owner review.',409);
    const s=row.state, at=iso();
    if (pi.status==='succeeded') {
      if (pi.amount_received!==s.policyConsent.total) fail('Received payment amount mismatch.',409);
      row=await recordTax(row);
      if (!row || !row.id) return {outcome:'wanted_tax_transaction_pending'};
      const paidState=row.state;
      await save(row,{...paidState,status:'paid',nextActionAt:null,manualReview:null,
        chargeAttempt:{...paidState.chargeAttempt,intent:pi.id,status:pi.status},
        approval:{...paidState.approvalIntent,paidAt:at},payment:{intent:pi.id,charge:objectId(pi.latest_charge),total:pi.amount_received,at},
        ...(paidState.quote.taxCalculation?.snapshot?.destination.state==='PA'?{taxTransaction:{id:`sale/${pi.id}`,at,calculation:paidState.quote.taxCalculation.id,provider:'INTERNAL_LEDGER'}}:{}),
        history:[...paidState.history,{action:'payment_received',method:paidState.approvalIntent.method,version:paidState.approvalIntent.version,at}]});
      return {outcome:'wanted_paid_manual_fulfillment_only'};
    }
    return hold(row,'retired_custom_payment_not_settled');
  }
  async function paid(event, stripe) {
    assertCheckoutEnvironment(env);
    if (isProduction(env) && event.livemode !== true) fail('Test payments cannot update production custom orders.',409);
    const payload = event.data?.object;
    if (payload?.metadata?.order_kind !== "wanted") return null;
    if (event.type?.startsWith('payment_intent.')) {
      const pi = await stripe.paymentIntents.retrieve(payload.id);
      const row = await db().get(pi.metadata?.wanted_order_id);
      if (!row) fail('Unknown custom payment.',409);
      return {received:true,...await settle(row,pi)};
    }
    if (
      ![
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
      ].includes(event.type)
    )
      return { received: true, skipped: "wanted_unrelated_event" };
    const session = await stripe.checkout.sessions.retrieve(payload.id);
    if (session.mode === 'setup') return {received:true,skipped:'retired_custom_card_setup'};
    const row = await db().get(session.metadata?.wanted_order_id);
    if (
      !row ||
      row.session_id !== session.id ||
      session.metadata?.store_id !== STORE_ID ||
      session.metadata?.order_kind !== "wanted" ||
      session.mode !== "payment" ||
      session.currency !== "usd"
    )
      fail("Custom payment identity mismatch.", 409);
    if (
      session.livemode !== event.livemode ||
      session.livemode !== /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || "")
    )
      fail("Custom payment environment mismatch.", 409);
    if (session.payment_status !== "paid")
      return { received: true, skipped: "wanted_unpaid" };
    const q = row.state.quote;
    if (
      !q ||
      session.amount_subtotal !== q.amount ||
      session.amount_total !== q.amount + q.shipping ||
      session.total_details?.amount_shipping !== q.shipping ||
      session.total_details?.amount_discount
    )
      fail("Custom payment amount mismatch.", 409);
    if (row.state.status !== "approved_payment_pending") {
      if (row.state.payment?.session === session.id)
        return { received: true, outcome: "wanted_duplicate_suppressed" };
      fail("Custom payment requires owner review.", 409);
    }
    if(row.state.approvalIntent?.version!==row.state.proofs?.at(-1)?.version ||
      String(row.state.approvalIntent.version)!==session.metadata.proof_version ||
      row.state.checkoutAttempt?.id!==session.metadata.wanted_attempt)
      fail('Payment does not match current proof approval.',409);
    const shipping =
      session.shipping_details ||
      session.collected_information?.shipping_details;
    if (
      !shipping?.address ||
      shipping.address.country !== "US" ||
      !session.customer_details?.email
    )
      fail("Custom shipping details missing.", 409);
    await save(row, {
      ...row.state,
      status: "paid",
      approval: {...row.state.approvalIntent,paidAt:iso()},
      customer: {
        name: shipping.name,
        email: row.state.customer.email,
        shipping: shipping.address,
      },
      payment: {
        session: session.id,
        intent: session.payment_intent,
        total: session.amount_total,
        at: iso(),
      },
      history: [
        ...row.state.history,
        {
          action: "payment_received",
          event: event.id,
          at: iso(),
        },
      ],
    });
    return {
      received: true,
      outcome: "wanted_paid_manual_fulfillment_only",
    };
  }
  return {paid};
}

module.exports = {createLegacyReceiver};
