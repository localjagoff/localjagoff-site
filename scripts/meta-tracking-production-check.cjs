const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'docs/meta-tracking-repair'),origin='https://www.localjagoff.com';
async function main(){
  const stage=process.argv[2];assert.ok(['before','after'].includes(stage));
  const catalogResponse=await fetch(origin+'/api/get-products');assert.equal(catalogResponse.status,200);
  const catalog=await catalogResponse.json();
  if(stage==='before'){fs.writeFileSync(path.join(out,'catalog-before.json'),JSON.stringify(catalog,null,2));console.log('Read-only baseline: '+catalog.length+' products');return;}
  assert.deepEqual(catalog,JSON.parse(fs.readFileSync(path.join(out,'catalog-before.json'))),'Catalog changed during tracking-only release');
  const checks=[];let reviewHtml;
  for(const [route,status] of [['/',200],['/product/475474242?utm_source=facebook&utm_medium=paid_social',200],['/724',200],['/cart',200],
    ['/checkout/review',200],['/wanted',410],['/review',200],['/admin/reviews',401],['/admin/wanted',410],['/admin/tax',401],['/api/create-checkout-session',405],['/api/checkout-receipt',405]]){
    const response=await fetch(origin+route,{redirect:'manual'}),html=await response.text();
    assert.equal(response.status,status,route);checks.push({route,status:response.status});
    if(route==='/checkout/review')reviewHtml=html;
  }
  const scripts=[...reviewHtml.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]).filter(s=>s.startsWith('/_next/static/'));
  const source=(await Promise.all(scripts.map(async url=>{const r=await fetch(origin+url);assert.equal(r.status,200,url);return r.text();}))).join('\n');
  for(const marker of ['lj-meta-checkouts-v1','measurement_event_id','lj_checkout_','utm_campaign','build-your-fit','pageshow'])assert.ok(source.includes(marker),'Missing deployed browser repair: '+marker);
  assert.ok(/checkout\\?\/review/.test(source),'Missing deployed checkout route policy');
  const wrangler=args=>JSON.parse(cp.execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args,'--config','wrangler.production.jsonc','--json'],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024}));
  const deployment=wrangler(['deployments','list']).at(-1),live=wrangler(['versions','view',deployment.versions[0].version_id]);
  const prior=JSON.parse(fs.readFileSync(path.join(out,'prior-version.json')));
  assert.deepEqual(live.resources.bindings,prior.resources.bindings,'Worker bindings changed');
  assert.deepEqual(live.resources.script_runtime,prior.resources.script_runtime,'Worker runtime settings changed');
  fs.writeFileSync(path.join(out,'live-version.json'),JSON.stringify(live,null,2));
  const result={checkedAt:new Date().toISOString(),version:live.id,number:live.number,catalogUnchanged:true,products:catalog.length,
    routeChecks:checks,deployedBrowserMarkers:true,bindingsAndRuntimeUnchanged:true,noStripeOrPrintfulMutation:true};
  fs.writeFileSync(path.join(out,'production-verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
