// Only these safe labels can reach a log or an owner email. Never include response bodies.
const labels={
 payment_identity_mismatch:'Stripe payment identity mismatch',
 fulfillment_identity_mismatch:'Printful order identity mismatch',
 live_communication_environment_required:'live provider configuration missing',
 unlinked_order:'order link missing',invalid_provider_path:'invalid Printful path',
 invalid_lifecycle_session_read:'invalid Stripe session lookup',
 invalid_provider_pagination:'invalid Printful pagination',
 incomplete_provider_pagination:'incomplete Printful pagination',
 provider_read_budget:'Printful pagination limit reached',
 invalid_provider_response:'invalid Printful response',
 invocation_subrequest_budget:'Worker request limit reached',
 fresh_provider_check_required:'provider snapshot expired',
 reconciliation_claim_lost:'job lease changed',
 payment_read_unavailable:'Stripe response unavailable',
 fulfillment_read_unavailable:'Printful response unavailable'
};
function providerFailure(stage,response){
  const e=new Error(stage==='Stripe checkout'?'payment_read_unavailable':'fulfillment_read_unavailable');
  const raw=response?.headers?.get?.('retry-after');
  const seconds=raw?(/^\d+$/.test(raw)?Number(raw):(Date.parse(raw)-Date.now())/1000):0;
  return Object.assign(e,{stage,status:response?.status||0,retryAfter:Math.min(86400,Math.max(0,Math.ceil(seconds)||0))});
}
function retryPlan(error,attempt){
  const status=Number.isInteger(error?.status)?error.status:0;
  const stage=['Stripe checkout','Printful order','Printful items','Printful shipments'].includes(error?.stage)?error.stage:'lifecycle';
  const reason=stage!=='lifecycle'?stage+(status?' HTTP '+status:' network or timeout'):
    (Object.hasOwn(labels,error?.message)?labels[error.message]:'internal verification error');
  const immediate=(status>=400&&status<500&&![408,409,425,429].includes(status))||
    /^(payment_identity_mismatch|fulfillment_identity_mismatch|unlinked_order|live_communication_environment_required|invalid_provider_path|invalid_lifecycle_session_read)$/.test(error?.message);
  const delay=Math.max(error?.retryAfter||0,Math.min(14400,300*2**Math.min(attempt-1,6))+Math.floor(Math.random()*121));
  return {attempt,status,stage,reason,delay,alert:immediate||attempt>=5,category:immediate?reason.replaceAll(' ','-'):'persistent'};
}
async function reportFailure(store,reference,error,attempt,alertOwner,scope='verification'){
  const plan=retryPlan(error,attempt);
  const {alert,category,reason,delay}=plan;
  console.warn('lifecycle_retry',{scope,...plan});
  if(alert)await alertOwner(store,reference,
    scope+' failed on attempt '+attempt+' ('+reason+'). Next check in about '+Math.ceil(delay/60)+' minutes',
    'lifecycle-issue/'+reference+'/'+category);
  return plan;
}
module.exports={providerFailure,retryPlan,reportFailure};