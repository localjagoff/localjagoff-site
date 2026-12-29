const {test}=require('node:test'),assert=require('node:assert/strict')
const {addShirt}=require('../lib/home-shirts.cjs')
const origin='https://www.localjagoff.com'
const products=[513733610,513735458,513716664,511060909].map((id,i)=>({id,name:'Tee '+i,images:['/images/products/'+id+'/front.jpg'],
 variants:['S','M','L','XL','2XL','3XL','4XL','5XL'].map((size,j)=>({id:1000+i*10+j,size,price:[25,25,25,25,27,29,31,33][j].toFixed(2),availability:'in stock'}))}))
function storage(lines){
 let value=JSON.stringify(lines)
 return {getItem:k=>{assert.equal(k,'cart');return value},setItem:(k,s)=>{assert.equal(k,'cart');value=s},read:()=>JSON.parse(value)}
}
test('home shirts keep the existing cart, separate all sizes and use each selected variant price',()=>{
 const existing={id:123,variant_id:899,quantity:2},s=storage([existing])
 for(const p of products)for(const v of p.variants){
   assert(addShirt(s,origin,p,v));assert(addShirt(s,origin,p,v))
   assert.deepEqual(s.read().at(-1),{id:p.id,name:p.name,variant_id:v.id,price:v.price,variant_name:v.size,image:origin+p.images[0],quantity:2})
 }
 assert.equal(s.read().length,33);assert.deepEqual(s.read()[0],existing)
})
test('home shirts require a matching available size and respect the quantity limit',()=>{
 const p=products[0],v=p.variants[0],s=storage([{id:p.id,variant_id:v.id,quantity:99}])
 assert.equal(addShirt(s,origin,p,v),false)
 for(const bad of [undefined,products[1].variants[0],{...v,availability:'out of stock'}])assert.throws(()=>addShirt(s,origin,p,bad))
 assert.equal(s.read()[0].quantity,99);assert.equal(s.read().length,1)
})
