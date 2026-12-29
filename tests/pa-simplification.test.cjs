const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const root=require('node:path').resolve(__dirname,'..');
test('consolidated migrations preserve pre-existing production delivery jobs and social consent',async()=>{
  const pg=new PGlite();
  try{
    for(const sql of require('../lib/communications-schema.cjs'))await pg.exec(sql);
    await pg.exec("INSERT INTO comm_outbox(key,kind,payload_hash,status,provider_id) VALUES('delivery/fixture/123','delivery','fixture','sent','fixture_provider')");
    await pg.exec(fs.readFileSync('migrations/tax-v1.sql','utf8'));
    await pg.exec(fs.readFileSync('migrations/wanted-v1.sql','utf8'));
    const row=(await pg.query("SELECT kind,status,provider_id FROM comm_outbox WHERE key='delivery/fixture/123'")).rows[0];
    assert.deepEqual(row,{kind:'delivery',status:'sent',provider_id:'fixture_provider'});
    const columns=(await pg.query("SELECT column_name FROM information_schema.columns WHERE table_name='comm_reviews'")).rows;
    assert.ok(columns.some(c=>c.column_name==='social_share_consent'));
    const tables=(await pg.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")).rows.map(r=>r.table_name);
    assert.deepEqual(tables.filter(t=>t.startsWith('tax_')).sort(),['tax_adjustments','tax_checkout_quotes','tax_sales']);
    await assert.rejects(pg.query("INSERT INTO tax_sales(key,order_id,paid_at,destination_state,order_day,data,fingerprint) VALUES('x','x',now(),'OH',current_date,'{}','x')"),/check/);
  }finally{await pg.close();}
});
test('runtime has no nationwide projections, registration flags, monitoring jobs or research imports',()=>{
  const files=[];
  function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const path=require('node:path').join(dir,entry.name);
    if(entry.isDirectory())walk(path);else if(/\.(js|cjs|sql)$/.test(path))files.push(path);
  }}
  for(const dir of ['lib','api','pages','components','migrations','tax-rules'])walk(require('node:path').join(root,dir));
  for(const file of files)assert.doesNotMatch(fs.readFileSync(file,'utf8'),
    /nexus-rules|nexus-monitor|monitorAndQueue|NEXUS_ALERTS_ENABLED|TAX_LEDGER_ENABLED|STOREFRONT_INTERNAL_TAX_ENABLED|WANTED_INTERNAL_TAX_ENABLED|WANTED_TAX_ENABLED|docs\/tax-research|COLLECTION_ACTIVE/,
    file);
  assert.equal(fs.existsSync(require('node:path').join(root,'pages/admin/nexus.js')),false);
});
test('39 explicitly classified apparel IDs are exempt; wall-art formats are taxable',()=>{
  const products=require('../lib/product-tax.cjs');
  const ids=[...require('../lib/commerce-policy.cjs').APPROVED_PRODUCT_IDS];
  assert.equal(ids.length,39);assert.equal(Object.keys(products.assignments).length,39);
  for(const id of ids)assert.equal(products.productGate({id}).status,'PA_EXEMPT');
  for(const category of ['poster','canvas','framed_poster'])assert.equal(products.gate(category).status,'PA_TAXABLE');
  assert.equal(products.productGate({id:999999}).error,'Pennsylvania tax classification required.');
});
test('removing national tax rules retains postal-state validation without non-PA county lookups',()=>{
  const address={line1:'100 Synthetic St',city:'Synthetic',state:'ZZ',postal_code:'12345',country:'US'};
  assert.throws(()=>require('../lib/storefront-tax.cjs').address(address),/complete US/);
  assert.equal(require('../lib/us-delivery.cjs').validState('DC'),true);
});
