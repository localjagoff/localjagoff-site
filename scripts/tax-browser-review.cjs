const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
async function main(){
  const out=path.resolve('docs/pa-only-tax/screenshots');fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:'msedge'});const results=[];
  try{
    for(const [label,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]){
      const context=await browser.newContext({viewport,httpCredentials:{username:'owner',password:'fixture'}});
      await context.route('**/*',route=>new URL(route.request().url()).hostname==='localhost'?route.continue():route.abort());
      const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      for(const route of ['tax']){
        await page.goto('http://localhost:3036/admin/'+route);await page.getByText('Net PA tax collected',{exact:true}).waitFor();
        assert.equal(await page.locator('main [role="alert"]').count(),0);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`${label} ${route} overflow`);
        await page.screenshot({path:path.join(out,`${route}-${label}.png`),fullPage:false});
        results.push({label,route,ownerDataLoaded:true,noPageOverflow:true});
      }
      // Retired feature must be unavailable on desktop and mobile.
      const retired=await page.goto('http://localhost:3036/wanted');
      assert.equal(retired.status(),410);
      results.push({label,route:'wanted',retiredStatus:410});
      await page.evaluate(()=>sessionStorage.setItem('localjagoff-checkout-draft',JSON.stringify({items:[{id:430964873,variant_id:11,quantity:1}]})));
      await page.goto('http://localhost:3036/checkout/review');
      for(const [label,value] of [['Full name','Synthetic Buyer'],['Email','buyer@example.test'],['Street address','100 Synthetic Street'],['City','Pittsburgh'],['State','PA'],['ZIP code','15222']])await page.getByLabel(label,{exact:true}).fill(value);
      await page.getByRole('button',{name:'Review Total'}).click();await page.getByRole('heading',{name:'Order Summary'}).waitFor();
      if(await page.getByRole('button',{name:'Decline optional',exact:true}).count())await page.getByRole('button',{name:'Decline optional',exact:true}).click();
      assert.equal(await page.locator('main [role="alert"]').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await page.screenshot({path:path.join(out,`checkout-${label}.png`),fullPage:true});
      assert.equal(await page.getByText('$0.00',{exact:true}).count(),1);
      results.push({label,route:'checkout/review',syntheticExemptPAQuote:true,noPageOverflow:true});
      assert.deepEqual(errors,[]);await context.close();
    }
    fs.writeFileSync(path.resolve('docs/pa-only-tax/browser-results.json'),JSON.stringify({syntheticOnly:true,results},null,2));
    console.log(JSON.stringify({syntheticOnly:true,results,screenshots:out}));
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
