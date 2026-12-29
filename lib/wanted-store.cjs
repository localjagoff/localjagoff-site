// Existing order lookup and CAS settlement/ledger writes only.
const { neon } = require("@neondatabase/serverless");
const { fail } = require("./wanted-policy.cjs");
const {wantedSale,fingerprint}=require('./tax-ledger.cjs');
function createStore(env, sqlClient) {
  if (!env.DATABASE_URL && !sqlClient)
    fail("Custom orders are not configured.", 503);
  const sql = sqlClient || neon(env.DATABASE_URL);
  const query = (q, p = []) => sql.query(q, p);
  return {
    async get(id) {
      return (await query("SELECT * FROM wanted_orders WHERE id=$1", [id]))[0];
    },
    async save(row, state, sessionId = row.session_id) {
      const internal=state.quote?.taxCalculation?.engine==='local-jagoff-pa';
      const sale=internal&&state.payment&&!row.state.payment?wantedSale(row.id,state):null;
      const adjustment=internal&&state.quote.taxCalculation.snapshot.destination.state==='PA'&&state.status==='refunded'&&row.state.status!=='refunded'?{
        key:`refund/${state.payment.intent}/full`,saleKey:`sale/${state.payment.intent}`,occurredAt:new Date().toISOString(),
        total:state.payment.total,tax:state.quote.tax,stateTax:state.quote.taxCalculation.snapshot.stateTax,
        localTax:state.quote.taxCalculation.snapshot.localTax,reason:'Verified complete Stripe refund',customerCreditVerified:true,
        state:state.quote.taxCalculation.snapshot.destination.state,taxableMerchandise:state.quote.taxCalculation.snapshot.taxable,
        exemptMerchandise:state.quote.taxCalculation.snapshot.exempt,shipping:state.quote.shipping,
        taxableShipping:state.quote.taxCalculation.snapshot.taxableShipping,
        ruleVersion:state.quote.taxCalculation.version}:null;
      const result = await query(
        `WITH saved AS (UPDATE wanted_orders SET state=$3,session_id=$4,revision=revision+1,updated_at=now()
         WHERE id=$1 AND revision=$2 RETURNING *) SELECT *${sale?', tax_append_sale($5::jsonb,$6) AS tax_ledger_key':adjustment?', tax_append_adjustment($5::jsonb,$6) AS tax_adjustment_key':''} FROM saved`,
        [row.id, row.revision, JSON.stringify(state), sessionId,
          ...(sale||adjustment?[JSON.stringify(sale||adjustment),fingerprint(sale||adjustment)]:[])],
      );
      if (!result.length)
        fail("This order changed. Refresh and try again.", 409);
      return result[0];
    },
  };
}
module.exports = { createStore };
