const {adminAuthorized}=require('./communications-auth.cjs');
const {createStore}=require('./tax-store.cjs');
const {summary}=require('./tax-ledger.cjs');
const {fail}=require('./wanted-policy.cjs');
function date(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||
    new Date(v).toISOString().slice(0,10)!==v)fail('Invalid date.');
  return v;
}
function createHandler({env=process.env,store,now=Date.now}={}){
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(!adminAuthorized(req,env)){res.setHeader('WWW-Authenticate','Basic realm="Local Jagoff Admin"');return res.status(401).json({error:'Owner login required.'});}
    if(req.method!=='GET')return res.status(405).json({error:'Read-only PA report.'});
    try{
      const year=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric'}).format(new Date(now()));
      const start=date(req.query?.start||year+'-01-01'),end=date(req.query?.end||(Number(year)+1)+'-01-01');
      if(start>=end||Date.parse(end)-Date.parse(start)>740*86400000)fail('Choose a period of at most two years.');
      const db=store||createStore(env),sales=await db.sales(start,end),adjustments=await db.adjustments(start,end);
      return res.json({period:{start,end},filing:summary(sales,adjustments),
        coverage:'PA direct sales recorded after activation only. Refunds require verified customer credits.'});
    }catch(error){return res.status(error.status||503).json({error:error.status?error.message:'PA tax records are unavailable.'});}
  };
}
module.exports={createHandler};
