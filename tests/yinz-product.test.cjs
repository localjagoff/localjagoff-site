const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {curateProduct}=require('../lib/catalog.cjs');
const snap=require('../lib/catalog-snapshot.cjs');
const {shippingQuote}=require('../lib/shipping-policy.cjs');
const {resolveCart}=require('../lib/commerce.cjs');
const id=511060909, title='Fire Mike McCarthy T-Shirt';
const record={sync_product:{id,name:title,is_ignored:false},sync_variants:['S','M','L','XL','2XL','3XL','4XL','5XL'].map((size,i)=>({
 id:5730065143+i,name:title+' / '+size,color:'Black',size,is_ignored:false,synced:true,sync_product_id:id,availability_status:'active',currency:'USD',retail_price:[25,25,25,25,27,29,31,33][i].toFixed(2)
}))};
const item=curateProduct(record,id);
test('one approved shirt, eight size-specific offers and four original views',async()=>{
 assert.equal(item.name,title);assert.equal(item.category,'tees');assert.equal(item.images.length,4);
 assert.equal(item.variants.length,8);assert.match(item.description,/SIT DAHN/);
 for (const v of item.variants){
  const resolved=await resolveCart([{id,variant_id:v.id,quantity:1}],{apiKey:'fixture',fetchImpl:async(url,opts)=>{
    assert.equal(opts.method,'GET');assert.equal(url,'https://api.printful.com/sync/products/511060909?store_id=18032822');
    return Response.json({result:record});
  }});
  assert.equal(resolved[0].unit_amount,v.unit_amount);assert.equal(shippingQuote(resolved,v.unit_amount).amount,495);
 }
 for(const patch of [{color:'White'},{id:5730065151},{is_ignored:true},{availability_status:'discontinued'},{synced:false}]){
   assert.equal(curateProduct({...record,sync_variants:[{...record.sync_variants[0],...patch}]},id),null)
 }
});
module.exports={record};
