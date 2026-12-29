const budget=require('./invocation-budget.cjs');
const {APPROVED_PRODUCT_IDS,HIDDEN_PRODUCT_IDS,variantColorApproved}=require('./commerce-policy.cjs');
const productImages=require('./product-images.cjs');
const {loadProduct}=require('./catalog.cjs');
const {catalogProducts}=require('./discovery.cjs');
const {isProduction}=require('./deployment.cjs');
const {merchandiseProduct}=require('./product-merchandising.cjs');

const IDS=[...APPROVED_PRODUCT_IDS].filter(id=>!HIDDEN_PRODUCT_IDS.has(id)).sort((a,b)=>a-b);
const POLICY=JSON.stringify(IDS);
// Keep existing products visible while both new tees are verified by Printful.
// Never extend the source age or expose a partially refreshed cycle.
const PREVIOUS_POLICY='[428821578,428851513,428851608,428851698,428851907,428980566,428982889,428983169,429536493,429728777,429821634,430964873,471744283,471744585,471744647,471950476,473689891,473808622,473834484,473981186,473985115,473987159,473987719,473990688,473991005,475168585,475453387,475454664,475457459,475461765,475474242,475474870,475475243,477543914,477565314,511060909,513716664]';
const NEW_TEES=[513733610,513735458];
const RETIRED_PRODUCT_IDS=new Set([430697388,471744477,473808088,429208592]);
const MAX_AGE_MS=150*60*1000;
const SCHEMA=`CREATE TABLE IF NOT EXISTS public_catalog_snapshot (
  id integer PRIMARY KEY CHECK(id=1), policy text NOT NULL, version integer NOT NULL DEFAULT 0,
  cursor integer NOT NULL DEFAULT 0 CHECK(cursor>=0), pending text NOT NULL DEFAULT '[]',
  cycle_started_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), published text,
  published_source_at text, updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`;

function configured(env){
  return env.CATALOG_SNAPSHOT_ENABLED==='true'&&Boolean(env.PUBLIC_CATALOG_DB)&&
    (isProduction(env)||(env.CLOUDFLARE_WORKER_NAME==='localjagoff-review'&&env.COMMERCE_ENV==='preview'&&
      env.SITE_URL==='https://localjagoff-review.localjagoff-site.workers.dev'));
}
function createSnapshotStore(env,{database=env.PUBLIC_CATALOG_DB}={}){
  if(!configured(env))throw Error('catalog_snapshot_disabled');
  const query=async(text,params=[])=>{
    budget.consume();
    return (await database.prepare(text).bind(...params.map(v=>typeof v==='boolean'?Number(v):v)).all()).results;
  };
  return {
    async read(){
      const row=(await query('SELECT * FROM public_catalog_snapshot WHERE id=1'))[0];
      return row?{...row,pending:JSON.parse(row.pending),published:row.published===null?null:JSON.parse(row.published)}:undefined;
    },
    async initialize(){
      await query('INSERT INTO public_catalog_snapshot(id,policy) VALUES(1,?1) ON CONFLICT DO NOTHING',[POLICY]);
    },
    async reset(version,additions=null){
      return (await query(`UPDATE public_catalog_snapshot SET policy=?2,version=version+1,cursor=0,
        pending='[]',cycle_started_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        published=CASE WHEN policy=?3 AND ?4 IS NOT NULL AND published IS NOT NULL
          THEN json_insert(published,'$[#]',json_extract(?4,'$[0]'),'$[#]',json_extract(?4,'$[1]'))
          WHEN policy IN (?2,?3) THEN published ELSE NULL END,
        published_source_at=CASE WHEN policy IN (?2,?3) THEN published_source_at ELSE NULL END
        WHERE id=1 AND version=?1 RETURNING id`,[version,POLICY,PREVIOUS_POLICY,additions ? JSON.stringify(additions) : null])).length===1;
    },
    async advance(state,products,complete,nextCursor=state.cursor+1){
      // Anchor freshness to the first successful provider fetch, not idle initialization.
      // One minute conservatively includes request latency and small clock differences.
      return (await query(`UPDATE public_catalog_snapshot SET version=version+1,
        cursor=CASE WHEN ?4 THEN 0 ELSE ?5 END,
        pending=CASE WHEN ?4 THEN '[]' ELSE ?3 END,
        published=CASE WHEN ?4 THEN ?3 ELSE published END,
        published_source_at=CASE WHEN ?4 THEN cycle_started_at ELSE published_source_at END,
        cycle_started_at=CASE WHEN cursor=0 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute')
          WHEN ?4 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE cycle_started_at END,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id=1 AND version=?1 AND policy=?2
        AND cycle_started_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-150 minutes') RETURNING id`,
      [state.version,POLICY,JSON.stringify(products),complete,nextCursor])).length===1;
    },
    async published(){
      const row=(await query(`SELECT published FROM public_catalog_snapshot WHERE id=1 AND policy IN (?1,?2)
        AND published_source_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-150 minutes')
        AND published_source_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,[POLICY,PREVIOUS_POLICY]))[0];
      return row?.published?JSON.parse(row.published):undefined;
    },
    async product(id){
      const row=(await query(`SELECT (SELECT value FROM json_each(published)
        WHERE json_extract(value,'$.id')=?2) AS product FROM public_catalog_snapshot
        WHERE id=1 AND policy IN (?1,?3) AND published IS NOT NULL
        AND published_source_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-150 minutes')
        AND published_source_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,[POLICY,id,PREVIOUS_POLICY]))[0];
      if(!row)throw Error('catalog_snapshot_unavailable');
      return row.product?JSON.parse(row.product):null;
    },
  };
}
async function readSnapshot(env,{store=createSnapshotStore(env)}={}){
  const published=await store.published();
  if(!Array.isArray(published))throw Error('catalog_snapshot_unavailable');
  const products=published.filter(p=>!RETIRED_PRODUCT_IDS.has(p?.id));
  const approved=new Set(IDS);
  if(products.some(p=>!approved.has(p?.id)))throw Error('catalog_snapshot_policy_mismatch');
  return catalogProducts(products.map(restrictSnapshotVariants).filter(Boolean)).map(merchandiseProduct);
}
async function readProductSnapshot(env,id,{store=createSnapshotStore(env)}={}){
  if(!IDS.includes(Number(id)))return null;
  const product=await store.product(Number(id));
  if(product===null)return null;
  if(product?.id!==Number(id))throw Error('catalog_product_mismatch');
  const restricted=restrictSnapshotVariants(product);
  return restricted ? merchandiseProduct(catalogProducts([restricted])[0]) : null;
}
function restrictSnapshotVariants(product) {
  if(!require('./product-tax.cjs').productGate(product).allowed)throw Error('Pennsylvania tax classification required.');
  if(Number(product.id)!==473808622)return product;
  // Apply revocation on reads too, before the next complete provider refresh.
  const variants=product.variants.filter(v=>variantColorApproved(product,v));
  if(!variants.length)return null;
  const images=productImages[product.id];
  return {...product,variants,images,thumbnail_url:images[0],
    retail_price:(Math.min(...variants.map(v=>v.unit_amount))/100).toFixed(2)};
}
async function refreshStep(env,{store,readProduct=loadProduct,now=Date.now}={}){
  if(!configured(env))return {outcome:'catalog_snapshot_disabled'};
  store??=createSnapshotStore(env);
  const state=await store.read();
  if(!state){await store.initialize();return {outcome:'catalog_initialized'};}
  const started=Date.parse(state.cycle_started_at);
  // D1 and Worker clocks can differ slightly; do not discard a new cycle for millisecond skew.
  if(state.policy!==POLICY||!Number.isFinite(started)||started>now()+5000||now()-started>=MAX_AGE_MS||
    !Number.isInteger(state.cursor)||state.cursor<0||state.cursor>=IDS.length){
    // Only append both verified live Printful results during this exact policy change.
    // The original source timestamp and version compare-and-swap remain authoritative.
    let additions=null;
    if(state.policy===PREVIOUS_POLICY && Array.isArray(state.published) &&
       JSON.stringify(state.published.map(p=>p.id).sort((a,b)=>a-b))===PREVIOUS_POLICY &&
       Date.parse(state.published_source_at)<=now() && now()-Date.parse(state.published_source_at)<MAX_AGE_MS){
      const incoming=[];
      for(const id of NEW_TEES){
        const item=await readProduct(id,{apiKey:env.PRINTFUL_API_KEY});
        if(item?.id!==id)return {outcome:'catalog_products_pending'};
        incoming.push(item);
      }
      additions=catalogProducts(incoming);
    }
    const changed=await store.reset(state.version,additions);
    return {outcome:changed?'catalog_cycle_reset':'catalog_refresh_raced'};
  }
  if(!Array.isArray(state.pending))throw Error('catalog_pending_invalid');
  // On a missing publication only, recover the full catalog in bounded
  // batches. Keep normal refreshes at one request and never publish partial data.
  const count=state.published===null && state.published_source_at===null ? 19 : 1;
  const nextCursor=Math.min(IDS.length,state.cursor+count);
  const incoming=[];
  for(let i=state.cursor;i<nextCursor;i++){
    const product=await readProduct(IDS[i],{apiKey:env.PRINTFUL_API_KEY});
    if(product&&product.id!==IDS[i])throw Error('catalog_product_mismatch');
    if(product)incoming.push(product);
  }
  const products=catalogProducts([...state.pending,...incoming]);
  const allowed=new Set(IDS.slice(0,nextCursor));
  if(products.some(p=>!allowed.has(p.id)))throw Error('catalog_pending_policy_mismatch');
  const complete=nextCursor===IDS.length;
  const changed=await store.advance(state,products,complete,nextCursor);
  return {outcome:!changed?'catalog_refresh_raced':complete?'catalog_published':'catalog_product_refreshed',
    product_id:IDS[state.cursor],products:products.length};
}
module.exports={IDS,POLICY,PREVIOUS_POLICY,MAX_AGE_MS,SCHEMA,configured,createSnapshotStore,readSnapshot,readProductSnapshot,refreshStep};
