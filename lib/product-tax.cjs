// Explicit owner-approved product identities, not a name-based legal classifier.
const groups = {
  hoodie:[475474242,473981186,473991005,473987159,473987719,473990688,475168585,428983169,428821578],
  sweatshirt:[475475243],beanie:[475453387,475454664,475457459,475461765],
  baseball_cap:[428980566,428851907],
  tshirt:[513733610,513735458,513716664,511060909,477565314,477543914,475474870,473985115,473808622,473834484,473689891,471744647,471744585,471950476,471744283,
    430964873,429821634,429728777,429536493,428982889,428851698,428851608,428851513],
};
const assignments=Object.fromEntries(Object.entries(groups).flatMap(([category,ids])=>ids.map(id=>[id,category])));
const categories={
  tshirt:'PA_EXEMPT',hoodie:'PA_EXEMPT',sweatshirt:'PA_EXEMPT',beanie:'PA_EXEMPT',baseball_cap:'PA_EXEMPT',
  PA_EXEMPT:'PA_EXEMPT',PA_TAXABLE:'PA_TAXABLE',poster:'PA_TAXABLE',canvas:'PA_TAXABLE',framed_poster:'PA_TAXABLE'
};
const error='Pennsylvania tax classification required.';
function classify(category) {
  const status=categories[category];
  return {status:status||null,source:status==='PA_EXEMPT'?'clothing':'property',error:status?null:error};
}
function gate(category){const result=classify(category);return {...result,allowed:!!result.status};}
function productGate(product,variant){
  const category=assignments[Number(product?.id)];
  if(variant?.taxCategory&&variant.taxCategory!==category)return {allowed:false,error};
  return {...gate(category),category};
}
module.exports={classify,gate,productGate,assignments,categories};
