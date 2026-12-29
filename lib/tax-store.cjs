const {neon}=require('@neondatabase/serverless');
const {fail}=require('./wanted-policy.cjs');
const {fingerprint}=require('./tax-ledger.cjs');
function createStore(env=process.env,client){
  if(!client&&!env.DATABASE_URL)fail('PA tax database is not configured.',503);
  const sql=client||neon(env.DATABASE_URL),query=(q,p=[])=>sql.query(q,p);
  return {
    async saveCheckoutQuote(key,data){return query('SELECT tax_save_checkout_quote($1,$2::jsonb)',[key,JSON.stringify(data)]);},
    async checkoutQuote(key){return (await query('SELECT data FROM tax_checkout_quotes WHERE key=$1',[key]))[0]?.data;},
    async sale(key){return (await query('SELECT data FROM tax_sales WHERE key=$1',[key]))[0]?.data;},
    async saleAdjustments(key){return (await query('SELECT data FROM tax_adjustments WHERE sale_key=$1 ORDER BY key',[key])).map(r=>r.data);},
    async recordRefund(value,previous,actor){return query('SELECT tax_record_verified_refund($1::jsonb,$2,$3::jsonb,$4)',
      [JSON.stringify(value),fingerprint(value),JSON.stringify(previous.map(a=>a.key).sort()),actor]);},
    async sales(start,end){return (await query('SELECT data FROM tax_sales WHERE order_day >= $1::date AND order_day < $2::date ORDER BY paid_at',[start,end])).map(r=>r.data);},
    async adjustments(start,end){return (await query("SELECT data FROM tax_adjustments WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'America/New_York') AND occurred_at < ($2::date::timestamp AT TIME ZONE 'America/New_York') ORDER BY occurred_at",[start,end])).map(r=>r.data);},
    async appendSale(sale){
      if(sale.state!=='PA')fail('Only PA sales belong in the PA ledger.',409);
      const prior=await this.sale(sale.key);
      const value=prior?{...sale,paidAt:prior.paidAt,orderDay:prior.orderDay}:sale;
      return query('SELECT tax_append_sale($1::jsonb,$2)',[JSON.stringify(value),fingerprint(value)]);
    }
  };
}
module.exports={createStore};
