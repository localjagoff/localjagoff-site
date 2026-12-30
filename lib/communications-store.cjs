const crypto = require('node:crypto');
const { neon } = require('@neondatabase/serverless');
const {ORDER_SENDER,SUPPORT}=require('./customer-mail.cjs');

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value;
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(canonical(value))).digest('hex');
async function alertOwner(store,reference,reason,key=`lifecycle-alert/${reference}`) {
  await store.enqueue(key,'owner_alert',reference,{
    from:ORDER_SENDER,to:[SUPPORT],reply_to:SUPPORT,
    subject:`HIGH PRIORITY: lifecycle verification requires review ${reference}`,
    text:`Local Jagoff order ${reference}: ${reason}. Customer review messages are deferred. Inspect the existing payment and fulfillment order; do not duplicate, confirm, pay, refund or cancel without owner review.`,
  });
}
function createStore(env = process.env, {sqlClient} = {}) {
  if (env.COMMUNICATIONS_ENABLED !== 'true' || !env.DATABASE_URL) throw new Error('communications_unavailable');
  const sql = sqlClient || neon(env.DATABASE_URL);
  const query = (text, params = []) => sql.query(text, params,{fetchOptions:{signal:AbortSignal.timeout(15000)}});
  return {
    sql, query,
    async nextFastDue() {
      const rows=await query(`SELECT min(due) AS due FROM (
        SELECT min(next_attempt_at) AS due FROM comm_outbox WHERE status='pending'
        UNION ALL SELECT min(lease_until) FROM comm_outbox WHERE status='sending'
        UNION ALL SELECT min(greatest(next_due_at,coalesce(reconcile_lease_until,next_due_at)))
          FROM comm_orders WHERE printful_id IS NOT NULL AND lifecycle_complete=false
      ) due_work`);
      return rows[0]?.due??null;
    },
    async order(reference,{lifecycleOnly=false}={}) {
      const columns=lifecycleOnly?'reference,session_id,printful_id,suppress_reviews,unresolved,reconcile_generation,review_manual_reason':'*';
      return (await query(`SELECT ${columns} FROM comm_orders WHERE reference=$1`,[reference]))[0];
    },
    async hasJob(key) { return (await query('SELECT key FROM comm_outbox WHERE key=$1', [key])).length > 0; },
    async reviewSubmitted(reference) { return (await query('SELECT 1 FROM comm_reviews WHERE order_ref=$1 LIMIT 1',[reference])).length>0; },
    async startOwner({reference,session,customer,items,summary,payload}) {
      // Persist the paid-order warning before fulfillment, including a crash-safe deadline.
      await sql.transaction([
        sql.query(`INSERT INTO comm_orders(reference,session_id,customer,items,owner_summary)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(reference) DO UPDATE
          SET owner_summary=coalesce(comm_orders.owner_summary,EXCLUDED.owner_summary)`,
          [reference,session.id,JSON.stringify(customer),JSON.stringify(items),JSON.stringify(summary)]),
        sql.query(`INSERT INTO comm_outbox(key,kind,order_ref,payload,payload_hash,next_attempt_at)
          VALUES($1,'owner_alert',$2,$3,$4,now()+interval '5 minutes') ON CONFLICT DO NOTHING`,
          [`owner/${reference}`,reference,JSON.stringify(payload),hash(payload)]),
      ],{fetchOptions:{signal:AbortSignal.timeout(15000)}});
    },
    async resolveOwner(reference,recoveryPayload) {
      await sql.transaction([
        // Retire only the untouched crash warning after the durable link. Preserve its key
        // for webhook deduplication. A claimed or attempted warning still needs recovery.
        sql.query(`UPDATE comm_outbox SET status='suppressed',last_error='verified_order_linked'
          WHERE key=$1 AND kind='owner_alert' AND status='pending' AND first_attempt_at IS NULL
          AND EXISTS (SELECT 1 FROM comm_orders o WHERE o.reference=comm_outbox.order_ref
            AND o.printful_id IS NOT NULL AND NOT o.unresolved)`,[`owner/${reference}`]),
        sql.query(`INSERT INTO comm_outbox(key,kind,order_ref,payload,payload_hash)
          SELECT $1,'owner_recovery',$2,$3,$4 FROM comm_outbox
          WHERE key=$5 AND kind='owner_alert' AND (first_attempt_at IS NOT NULL OR status IN ('sending','sent','held'))
          ON CONFLICT DO NOTHING`,
          [`owner-recovery/${reference}`,reference,JSON.stringify(recoveryPayload),hash(recoveryPayload),`owner/${reference}`]),
      ],{fetchOptions:{signal:AbortSignal.timeout(15000)}});
    },
    async expediteOwner(reference) {
      await query(`UPDATE comm_outbox SET next_attempt_at=now() WHERE key=$1
        AND kind='owner_alert' AND status='pending' AND first_attempt_at IS NULL`,[`owner/${reference}`]);
    },
    async recordPaid({reference,session,customer,items,payload,alreadySent,receiptUncertain=false}) {
      await sql.transaction([
        sql.query('INSERT INTO comm_orders(reference,session_id,customer,items) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
          [reference,session.id,JSON.stringify(customer),JSON.stringify(items)]),
        sql.query(`INSERT INTO comm_outbox(key,kind,order_ref,payload,payload_hash,status,sent_at,last_error)
          VALUES($1,'receipt',$2,$3,$4,$5,CASE WHEN $5='sent' THEN now() ELSE NULL END,$6) ON CONFLICT DO NOTHING`,
          [`receipt/${reference}`,reference,JSON.stringify(payload),hash(payload),alreadySent?'sent':receiptUncertain?'held':'pending',receiptUncertain?'historical_receipt_requires_review':null]),
      ],{fetchOptions:{signal:AbortSignal.timeout(15000)}});
    },
    async link(reference, id) {
      const result = await query(`UPDATE comm_orders SET printful_id=$2,unresolved=false,updated_at=now(),
        next_due_at=now(),lifecycle_complete=false,reconcile_reason='event',reconcile_generation=reconcile_generation+1
        WHERE reference=$1 AND (printful_id IS NULL OR printful_id=$2) RETURNING reference`, [reference,id]);
      if (!result.length) throw new Error('communication_order_link_conflict');
    },
    async claimReconciliation(mode='fallback') {
      return (await query(`WITH due AS (
        SELECT reference FROM comm_orders WHERE printful_id IS NOT NULL
        AND lifecycle_complete=false AND next_due_at<=now()
        AND $1 IN ('fallback','event')
        AND (reconcile_lease_until IS NULL OR reconcile_lease_until<now())
        ORDER BY CASE WHEN $1='event' AND reconcile_reason='event' THEN 0 ELSE 1 END,next_due_at FOR UPDATE SKIP LOCKED LIMIT 1)
        UPDATE comm_orders o SET reconcile_claim=$2,reconcile_lease_until=now()+interval '5 minutes'
        FROM due WHERE o.reference=due.reference RETURNING o.reference,o.session_id,o.printful_id,
          o.customer,o.items,o.suppress_reviews,o.unresolved,o.reconcile_generation,o.reconcile_claim,
          o.review_manual_reason,o.reconcile_reason`,[mode,crypto.randomUUID()]))[0];
    },
    async finishReconciliation(job,{complete=false,retry=false,continuation=false,delay=3600,attempt=1}={}) {
      // A webhook arriving during the lease must survive completion of this snapshot.
      const rows=await query(`UPDATE comm_orders SET reconcile_claim=NULL,reconcile_lease_until=NULL,
        lifecycle_complete=CASE WHEN reconcile_generation=$3 THEN $4 ELSE false END,
        next_due_at=CASE WHEN reconcile_generation<>$3 THEN now() WHEN $4 THEN NULL
          ELSE now()+($5*interval '1 second') END,
        reconcile_reason=CASE WHEN reconcile_generation<>$3 OR $7 THEN 'event' WHEN $6 THEN $8 ELSE 'fallback' END,
        last_checked_at=CASE WHEN $6 OR reconcile_generation<>$3 THEN last_checked_at ELSE now() END WHERE reference=$1 AND reconcile_claim=$2 RETURNING reference`,
        [job.reference,job.reconcile_claim,job.reconcile_generation,complete,continuation?15:delay,retry,continuation,`retry:${attempt}`]);
      if(!rows.length)throw new Error('reconciliation_claim_lost');
    },
    async contact(fields, challenge, ipHash, emailHash, payload) {
      const result = await query('SELECT comm_accept_contact($1,$2,$3,$4,$5,$6,$7) AS outcome',
        [fields.requestId,hash(fields),hash(challenge),ipHash,emailHash,JSON.stringify(payload),hash(payload)]);
      return result[0].outcome;
    },
    async enqueue(key,kind,reference,payload) {
      await query(`INSERT INTO comm_outbox(key,kind,order_ref,payload,payload_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [key,kind,reference,JSON.stringify(payload),hash(payload)]);
    },
    async claim(key) {
      // A lease is longer than provider timeout; expired leases reuse the same send key.
      return (await query(`WITH candidate AS (
        SELECT key FROM comm_outbox WHERE ($1::text IS NULL OR key=$1)
        AND ((status='pending' AND next_attempt_at<=now()) OR (status='sending' AND lease_until<now()))
        ORDER BY CASE WHEN kind='owner_alert' AND key LIKE 'owner-review/%' THEN 4
          WHEN kind='owner_alert' THEN 0 WHEN kind IN ('owner_order','owner_recovery') THEN 1
          WHEN kind='receipt' THEN 2 WHEN kind='contact' THEN 3 WHEN kind='review' THEN 5 ELSE 4 END,created_at
        FOR UPDATE SKIP LOCKED LIMIT 1)
        UPDATE comm_outbox j SET status='sending',claim_token=$2,lease_until=now()+interval '5 minutes',
          attempts=attempts+1
        FROM candidate WHERE j.key=candidate.key RETURNING j.*`, [key||null,crypto.randomUUID()]))[0];
    },
    async refreshReviewCopy(job,payload) {
      // Only the current lease can upgrade a pre-release invitation, before its first send.
      const rows=await query(`UPDATE comm_outbox SET payload=$4,payload_hash=$5
        WHERE key=$1 AND claim_token=$2 AND payload_hash=$3 AND kind='review'
        AND status='sending' AND lease_until>now() AND first_attempt_at IS NULL RETURNING key`,
        [job.key,job.claim_token,job.payload_hash,JSON.stringify(payload),hash(payload)]);
      if(!rows.length)throw new Error('outbox_claim_lost');
    },
    async prepareAttempt(job,reviewCheck) {
      // One transaction fences the lease/fresh review and reserves quota before a provider attempt.
      const rows=await query(`WITH eligible AS MATERIALIZED (
        SELECT j.key FROM comm_outbox j WHERE j.key=$1 AND j.claim_token=$2
        AND j.status='sending' AND j.lease_until>now()
        AND (j.kind<>'review' OR EXISTS(SELECT 1 FROM comm_orders o WHERE o.reference=j.order_ref
          AND o.reconcile_generation=$3 AND o.suppress_reviews=false AND o.unresolved=false
          AND o.review_manual_reason IS NULL AND $4::timestamptz BETWEEN now()-interval '60 seconds' AND now()
          AND o.review_due_at<=now() AND NOT EXISTS
            (SELECT 1 FROM comm_reviews r WHERE r.order_ref=o.reference))) FOR UPDATE OF j),
        quota AS MATERIALIZED (SELECT comm_take_rate('mail-attempts',86400,80) AS allowed FROM eligible),
        attempted AS (UPDATE comm_outbox SET first_attempt_at=coalesce(first_attempt_at,now())
          WHERE key IN (SELECT key FROM eligible) AND (SELECT allowed FROM quota) RETURNING first_attempt_at)
        SELECT EXISTS(SELECT 1 FROM eligible) AS eligible,
          coalesce((SELECT allowed FROM quota),false) AS allowed,
          (SELECT first_attempt_at FROM attempted) AS first_attempt_at`,
        [job.key,job.claim_token,reviewCheck?.generation??null,
          Number.isFinite(reviewCheck?.checkedAt)?new Date(reviewCheck.checkedAt).toISOString():null]);
      if(!rows[0]?.eligible){
        if(job.kind==='review')return 'review_changed_before_send';
        throw new Error('outbox_claim_lost');
      }
      if(!rows[0].allowed)return 'daily_mail_budget';
      if(!rows[0].first_attempt_at)throw new Error('outbox_attempt_not_persisted');
      return 'ready';
    },
    async markAttempt(job,reviewCheck) {
      const rows=await query(`UPDATE comm_outbox SET first_attempt_at=coalesce(first_attempt_at,now())
        WHERE key=$1 AND claim_token=$2 AND status='sending' AND lease_until>now()
        AND (kind<>'review' OR EXISTS(SELECT 1 FROM comm_orders o WHERE o.reference=order_ref
          AND o.reconcile_generation=$3 AND o.suppress_reviews=false AND o.unresolved=false
          AND o.review_manual_reason IS NULL AND $4::timestamptz BETWEEN now()-interval '60 seconds' AND now()
          AND o.review_due_at<=now() AND NOT EXISTS
            (SELECT 1 FROM comm_reviews r WHERE r.order_ref=o.reference))) RETURNING first_attempt_at`,
        [job.key,job.claim_token,reviewCheck?.generation??null,
          Number.isFinite(reviewCheck?.checkedAt)?new Date(reviewCheck.checkedAt).toISOString():null]);
      if (!rows.length && job.kind==='review') return null;
      if (!rows.length) throw new Error('outbox_claim_lost');
      return rows[0].first_attempt_at;
    },
    async finish(job,status,{providerId=null,error=null,delay=0}={}) {
      const result = await query(`UPDATE comm_outbox SET status=$3,provider_id=coalesce($4,provider_id),last_error=$5,
        sent_at=CASE WHEN $3='sent' THEN now() ELSE sent_at END,next_attempt_at=now()+($6*interval '1 second'),
        lease_until=NULL,claim_token=NULL WHERE key=$1 AND claim_token=$2 AND status='sending' RETURNING key`,
        [job.key,job.claim_token,status,providerId,error,delay]);
      if (!result.length) throw new Error('outbox_claim_lost');
    },
    async mailQuota() { return (await query("SELECT comm_take_rate('mail-attempts',86400,80) AS allowed"))[0].allowed; },
    async cleanup() {
      await sql.transaction([
        sql.query("DELETE FROM comm_rate WHERE window_start<now()-interval '2 days'"),
        sql.query("DELETE FROM comm_contact_requests WHERE created_at<now()-interval '30 days'"),
        sql.query("UPDATE comm_outbox SET payload=NULL WHERE status IN ('sent','suppressed') AND coalesce(sent_at,created_at)<now()-interval '30 days'"),
        sql.query(`UPDATE comm_orders o SET owner_summary=NULL WHERE unresolved=false
          AND updated_at<now()-interval '30 days' AND NOT EXISTS
          (SELECT 1 FROM comm_outbox j WHERE j.order_ref=o.reference AND j.status NOT IN ('sent','suppressed'))`),
        sql.query(`UPDATE comm_orders o SET customer='{}',review_token_hash=NULL,review_expires_at=NULL
          WHERE updated_at<now()-interval '180 days' AND unresolved=false
          AND (review_expires_at IS NULL OR review_expires_at<now())
          AND NOT EXISTS(SELECT 1 FROM comm_outbox j WHERE j.order_ref=o.reference AND j.status NOT IN ('sent','suppressed'))`),
        sql.query("DELETE FROM comm_events WHERE created_at<now()-interval '180 days'"),
        sql.query("DELETE FROM comm_preview_events WHERE created_at<now()-interval '30 days'"),
      ],{fetchOptions:{signal:AbortSignal.timeout(15000)}});
    },
  };
}
module.exports = {createStore,hash,alertOwner};
