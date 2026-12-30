const {reportFailure}=require('./lifecycle-retry.cjs');
const {sendViaResend,withFacebookOption} = require('./customer-mail.cjs');
const {hash,alertOwner} = require('./communications-store.cjs');
const {isProduction} = require('./deployment.cjs');

async function deliver(store, {key,env=process.env,send=sendViaResend,beforeReview,beforeDelivery,logger=console,now=Date.now()}={}) {
  // Preview may persist synthetic test jobs, but cannot contact the mail provider.
  if (!isProduction(env) || env.CUSTOMER_EMAIL_ENABLED !== 'true') return {outcome:'sending_disabled'};
  const job = await store.claim(key);
  if (!job) return {outcome:'no_due_job'};
  const hold = async reason => { await store.finish(job,'held',{error:reason}); return {outcome:reason}; };
  if (job.kind==='processing') {
    await store.finish(job,'suppressed',{error:'processing_email_retired'});
    return {outcome:'processing_email_retired'};
  }
  // Existing custom-order emails may link to retired private routes or promise a new charge.
  // Hold intact for owner review instead of sending, suppressing permanently, or deleting.
  if (job.kind.startsWith('wanted_')) return hold('retired_custom_order_manual_review');
  if (!job.payload || hash(job.payload)!==job.payload_hash) return hold('payload_integrity_failed');
  if (job.kind==='owner_order' && job.key==='owner/'+job.order_ref &&
      job.payload.subject==='PAID ORDER: Local Jagoff '+job.order_ref) {
    await store.finish(job,'suppressed',{error:'routine_owner_notice_retired'});
    return {outcome:'suppressed'};
  }
  if (job.first_attempt_at && now-Date.parse(job.first_attempt_at)>=23*60*60*1000) return hold('idempotency_window_requires_review');
  if (job.kind==='delivery') {
    const shipmentId=job.key.match(/^delivery\/LJ[a-f0-9]{24}\/([1-9]\d*)$/)?.[1];
    if (!beforeDelivery || !shipmentId) return hold('fresh_delivery_check_required');
    try {
      if (!await beforeDelivery(job.order_ref,shipmentId)) {
        await store.finish(job,'suppressed',{error:'delivery_no_longer_confirmed'});
        return {outcome:'suppressed'};
      }
    } catch(error) {
      const {delay,attempt}=await reportFailure(store,job.order_ref,error,1+Number(/^delivery_check_unavailable:([0-9]{1,6})$/.exec(job.last_error)?.[1]||0),alertOwner,'delivery');
      await store.finish(job,'pending',{error:'delivery_check_unavailable:'+attempt,delay});
      return {outcome:'delivery_check_unavailable'};
    }
  }
  let reviewCheck;
  if (job.kind==='review') {
    if (!beforeReview) return hold('fresh_review_check_required');
    try {
      const check=await beforeReview(job.order_ref);
      reviewCheck=check;
      if (!check.eligible) {
        const status=['waiting','whole_order_not_shipped','event_during_review_check','fresh_provider_check_required'].includes(check.reason)?'pending':'suppressed';
        const due=Date.parse(check.dueAt);
        await store.finish(job,status,{error:check.reason,delay:Number.isFinite(due)?Math.max(1,Math.ceil((due-Date.now())/1000)):3600});
        return {outcome:status};
      }
    } catch(error) {
      const {delay,attempt}=await reportFailure(store,job.order_ref,error,1+Number(/^review_check_unavailable:([0-9]{1,6})$/.exec(job.last_error)?.[1]||0),alertOwner,'review');
      await store.finish(job,'pending',{error:'review_check_unavailable:'+attempt,delay});
      return {outcome:'review_check_unavailable'};
    }
  }
  let payload=job.payload;
  if (job.kind==='review' && !job.first_attempt_at) {
    payload=withFacebookOption(job.payload);
    if (payload!==job.payload) await store.refreshReviewCopy(job,payload);
  }
  const attempt=await store.prepareAttempt(job,reviewCheck);
  if (attempt==='daily_mail_budget') {
    await store.finish(job,'pending',{error:'daily_mail_budget',delay:86400});
    return {outcome:'daily_mail_budget'};
  }
  let accepted;
  if(attempt==='review_changed_before_send'){
    const reviewed=job.kind==='review'&&await store.reviewSubmitted?.(job.order_ref);
    await store.finish(job,reviewed?'suppressed':'pending',{error:reviewed?'review_submitted':'review_changed_before_send',delay:reviewed?0:3600});
    return {outcome:reviewed?'suppressed':'review_changed_before_send'};
  }
  if(attempt!=='ready')throw new Error('outbox_attempt_not_persisted');
  try { accepted=await send(payload,job.key,{env}); }
  catch (error) {
    const terminal=error.status>=400 && error.status<500 && error.status!==429;
    await store.finish(job,terminal?'held':'pending', {error:terminal?'provider_rejected':'provider_retry',delay:Math.min(3600,60*2**Math.min(job.attempts,6))});
    return {outcome:terminal?'held':'retry_scheduled'};
  }
  // If persistence fails after provider acceptance, retain the lease and key for safe replay.
  await store.finish(job,'sent',{providerId:accepted.id});
  logger.info('customer_email_sent',{job_id:job.key,provider_id:accepted.id});
  return {outcome:'sent',jobId:job.key};
}
module.exports = {deliver};
