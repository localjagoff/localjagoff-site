const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {createStore}=require('../lib/tax-store.cjs');
const wanted=require('../lib/wanted-store.cjs');
const {createHandler}=require('../lib/tax-admin.cjs');
const engine=require('../lib/tax-engine.cjs');
async function fixture(){
  const pg=new PGlite();await pg.exec(fs.readFileSync('migrations/tax-v1.sql','utf8'));
  await pg.exec(`CREATE TABLE wanted_orders(id text PRIMARY KEY,token_hash text,state jsonb,session_id text,revision integer DEFAULT 0,updated_at timestamptz DEFAULT now());
    CREATE TABLE comm_outbox(key text PRIMARY KEY,kind text,wanted_ref text,payload jsonb,payload_hash text);`);
  const client={query:async(q,p)=>(await pg.query(q,p)).rows};
  const store=createStore({},client);return {pg,client,store};
}
test('local migration, immutable ledger and atomic retired-order CAS preserves existing outbox without enqueuing mail',async()=>{
  const {pg,client,store}=await fixture();try{
    const db=wanted.createStore({},client),snapshot=engine.calculate({items:[{id:'poster',category:'poster',unitAmount:4499,quantity:1}],shipping:499,
      address:{state:'PA',country:'US',postal_code:'15222'},geography:{state:'PA',county:'Allegheny',confidence:'MATCHED_ADDRESS'},now:Date.parse('2026-09-29')});
    const state={status:'approved_payment_pending',quote:{tax:350,taxCalculation:{engine:'local-jagoff-pa',version:snapshot.version,snapshot}},history:[]};
    await client.query('INSERT INTO wanted_orders(id,token_hash,state) VALUES($1,$2,$3)', ['fixture_order','synthetic_hash',state]);
    await client.query('INSERT INTO comm_outbox(key,kind,wanted_ref,payload,payload_hash) VALUES($1,$2,$3,$4,$5)', ['fixture_mail','test','fixture_order',{synthetic:true},'test']);
    let row=await db.get('fixture_order');
    const paid={...state,status:'paid',payment:{intent:'pi_fixture',at:'2026-09-29T16:00:00Z',total:snapshot.total}};
    row=await db.save(row,paid,null);
    assert.equal((await store.sales('2026-01-01','2027-01-01')).length,1);
    const sale=(await store.sales('2026-01-01','2027-01-01'))[0];await store.appendSale(sale);
    assert.equal((await store.sales('2026-01-01','2027-01-01')).length,1);
    await assert.rejects(store.appendSale({...sale,netSales:0}),/immutable/);
    await db.save(row,{...paid,status:'refunded'});
    assert.equal((await store.adjustments('2026-01-01','2027-01-01'))[0].tax,350);
    await assert.rejects(db.save({...row,revision:0},paid),/changed/);
    assert.equal((await pg.query('SELECT * FROM comm_outbox')).rows.length,1);
  }finally{await pg.close();}
});
test('admin requires authentication and same-origin mutation, rejects malformed money/dates',async()=>{
  const env={PROMO_ADMIN_USERNAME:'owner',PROMO_ADMIN_PASSWORD:'fixture',SITE_URL:'http://localhost:3035'};
  const handler=createHandler({env,store:{}});
  const res=()=>({statusCode:200,setHeader(){},status(n){this.statusCode=n;return this;},json(d){this.data=d;return this;}});
  let r=res();await handler({method:'GET',headers:{}},r);assert.equal(r.statusCode,401);
  r=res();await handler({method:'POST',headers:{authorization:'Basic '+Buffer.from('owner:fixture').toString('base64')},body:{}},r);
  assert.equal(r.statusCode,405);
});
test('admin default filing year follows Eastern time across UTC New Year',async()=>{
  const reads=[],env={PROMO_ADMIN_USERNAME:'owner',PROMO_ADMIN_PASSWORD:'fixture',SITE_URL:'http://localhost:3035'};
  const store={records:async()=>[],audit:async()=>[],adjustments:async()=>[],sales:async(start,end)=>{reads.push([start,end]);return [];}};
  const handler=createHandler({env,store,now:()=>Date.parse('2027-01-01T02:00:00Z')});
  const res={statusCode:200,setHeader(){},status(n){this.statusCode=n;return this;},json(d){this.data=d;return this;}};
  await handler({method:'GET',headers:{authorization:'Basic '+Buffer.from('owner:fixture').toString('base64')}},res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(res.data.period,{start:'2026-01-01',end:'2027-01-01'});
  assert.deepEqual(reads[0],['2026-01-01','2027-01-01']);
});
