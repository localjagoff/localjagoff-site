// Retained shared HMAC quote validation and historical total helper.
const crypto=require('node:crypto');
const {fail}=require('./wanted-policy.cjs');
const authorizedTotal=q=>q?.total??q?.amount+q?.shipping;
const addressFingerprint=a=>crypto.createHash('sha256').update(JSON.stringify(
  ['line1','line2','city','state','postal_code','country'].map(k=>a[k]||''))).digest('hex');
function secret(env){if(typeof env.COMMUNICATIONS_SECRET!=='string'||env.COMMUNICATIONS_SECRET.length<32)
  fail('Secure tax quoting is not configured.',503);return env.COMMUNICATIONS_SECRET;}
function sign(quote,address,env){
  const payload=Buffer.from(JSON.stringify({quote,addressHash:addressFingerprint(address)})).toString('base64url');
  return payload+'.'+crypto.createHmac('sha256',secret(env)).update(payload).digest('base64url');
}
function verify(token,format,size,address,env,now=Date.now){
  if(typeof token!=='string'||token.length>(format==='storefront'?65536:16384)||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))fail('Review the current tax and total before submitting.',409);
  const [payload,mac]=token.split('.'),expected=crypto.createHmac('sha256',secret(env)).update(payload).digest(),received=Buffer.from(mac,'base64url');
  if(received.length!==expected.length||!crypto.timingSafeEqual(received,expected))fail('Review the current tax and total before submitting.',409);
  let decoded;try{decoded=JSON.parse(Buffer.from(payload,'base64url').toString());}catch{fail('Invalid tax quote.',409);}
  const q=decoded.quote;
  if(decoded.addressHash!==addressFingerprint(address)||q?.format!==format||q?.size!==size||q?.currency!=='usd'||
    ![q.amount,q.shipping,q.tax,q.total].every(n=>Number.isSafeInteger(n)&&n>=0)||q.total!==q.amount+q.shipping+q.tax||
    q.taxCalculation?.engine!=='local-jagoff-pa'||!q.taxCalculation?.version||
    !Number.isFinite(Date.parse(q.createdAt))||!Number.isFinite(Date.parse(q.expiresAt))||
    Date.parse(q.createdAt)>now()||now()>=Date.parse(q.expiresAt))fail('Review the current tax and total before submitting.',409);
  return q;
}
module.exports={verify,sign,authorizedTotal,addressFingerprint};
