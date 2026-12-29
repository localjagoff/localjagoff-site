// Local-only synthetic review. All API traffic except this in-memory tax store is blocked.
const http=require('node:http');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {createStore}=require('../lib/tax-store.cjs');
const {createHandler}=require('../lib/tax-admin.cjs');
const engine=require('../lib/tax-engine.cjs');
const {wantedSale}=require('../lib/tax-ledger.cjs');
const port=Number(process.env.TAX_REVIEW_PORT||3036);
const env={SITE_URL:`http://localhost:${port}`,PROMO_ADMIN_USERNAME:'owner',PROMO_ADMIN_PASSWORD:'fixture',WANTED_ENABLED:'false'};
Object.assign(process.env,{PROMO_ADMIN_USERNAME:'owner',PROMO_ADMIN_PASSWORD:'fixture',SITE_URL:env.SITE_URL,WANTED_ENABLED:'false',PA_TAX_ENABLED:'true'});
process.env.PA_TAX_ENABLED='true';
async function start(){
  const pg=new PGlite();await pg.exec(fs.readFileSync('migrations/tax-v1.sql','utf8'));
  const store=createStore(env,{query:async(q,p)=>(await pg.query(q,p)).rows});
  const snapshot=engine.calculate({items:[{id:'poster',category:'poster',unitAmount:4499,quantity:1}],shipping:499,
    address:{state:'PA',country:'US',postal_code:'15222'},
    geography:{state:'PA',county:'Allegheny',confidence:'MATCHED_ADDRESS',provider:'SYNTHETIC_TEST_ONLY'},now:Date.parse('2026-09-29T16:00:00Z')});
  await store.appendSale(wantedSale('WJ_SYNTHETIC_REVIEW_ONLY',{quote:{taxCalculation:{snapshot}},payment:{intent:'pi_SYNTHETIC_REVIEW_ONLY',total:snapshot.total,at:'2026-09-29T16:00:00Z'}}));
  const handler=createHandler({env,store,now:()=>Date.parse('2026-09-29T16:00:00Z')});
  const next=require('next')({dev:false,hostname:'localhost',port});await next.prepare();
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,env.SITE_URL);
    if(![`localhost:${port}`,`127.0.0.1:${port}`].includes(req.headers.host)){res.writeHead(403);res.end();return;}
    if(url.pathname==='/api/tax-admin'){
      req.query=Object.fromEntries(url.searchParams);res.status=n=>{res.statusCode=n;return res;};res.json=d=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(d));return res;};
      try{if(req.method==='POST'){let body='';for await(const chunk of req){body+=chunk;if(body.length>32768)throw Error('Too large');}req.body=JSON.parse(body);}
        await handler(req,res);}catch{res.status(400).json({error:'Invalid local review request.'});}return;
    }
    if(url.pathname==='/api/create-checkout-session'&&req.method==='POST'){
      let body='';for await(const chunk of req){body+=chunk;if(body.length>32768){res.writeHead(413);res.end();return;}}
      const input=JSON.parse(body);
      if(input.action!=='quote'){res.writeHead(503);res.end(JSON.stringify({error:'Payments are blocked in synthetic local review.'}));return;}
      const result=await require('../lib/storefront-tax.cjs').calculate([
        {id:430964873,variant_id:11,taxCategory:'tshirt',unit_amount:3000,quantity:1,name:'Synthetic tee'}],499,null,input.address,
        {...env,COMMUNICATIONS_SECRET:'SYNTHETIC-REVIEW-ONLY-32-CHARACTER-SECRET'}, {store,now:()=>Date.parse('2026-09-30T16:00:00Z'),resolveGeography:async()=>({state:'PA',county:'Allegheny',confidence:'MATCHED_ADDRESS',provider:'SYNTHETIC_TEST_ONLY'})});
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
    }
    if(url.pathname.startsWith('/api/')){res.writeHead(503);res.end('Provider access disabled in local review');return;}
    await next.getRequestHandler()(req,res);
  });
  server.listen(port,'127.0.0.1',()=>console.log(`SYNTHETIC LOCAL ONLY: ${env.SITE_URL}/admin/tax (owner / fixture)`));
}
start().catch(e=>{console.error(e);process.exitCode=1;});
