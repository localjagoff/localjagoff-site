-- LOCAL ONLY. Apply after PA ledger and existing production communications.
BEGIN;
-- Apply explicitly after owner review. Never run automatically in a request.
CREATE TABLE IF NOT EXISTS wanted_orders (
  id text PRIMARY KEY,
  token_hash text NOT NULL,
  state jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  session_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wanted_orders_state_check CHECK (state->>'status' IN ('draft','awaiting_payment','awaiting_payment_setup','awaiting_design','proof_ready','awaiting_customer_approval','revision_requested','awaiting_revised_design','approved_payment_pending','approved','paid','ready_for_fulfillment','fulfilled','cancelled','refunded','denied'))
);
CREATE INDEX IF NOT EXISTS wanted_orders_status ON wanted_orders ((state->>'status'),created_at);
CREATE TABLE IF NOT EXISTS wanted_rate_limits (
  key text PRIMARY KEY,
  bucket timestamptz NOT NULL,
  count integer NOT NULL
);

CREATE INDEX IF NOT EXISTS wanted_next_action ON wanted_orders ((state->>'nextActionAt'))
 WHERE state->>'nextActionAt' IS NOT NULL;
ALTER TABLE comm_outbox ADD COLUMN IF NOT EXISTS wanted_ref text REFERENCES wanted_orders(id);
ALTER TABLE comm_outbox DROP CONSTRAINT IF EXISTS comm_outbox_kind_check;
ALTER TABLE comm_outbox ADD CONSTRAINT comm_outbox_kind_check CHECK (kind IN
 ('receipt','processing','shipment','delivery','review','contact','owner_alert','owner_order','owner_recovery',
 'wanted_order_received_owner','wanted_proof_ready_customer','wanted_revision_requested_owner',
 'wanted_revised_proof_ready_customer','wanted_approved_paid_owner','wanted_payment_confirmation_customer',
 'wanted_reminder_customer','wanted_payment_action_customer','wanted_denied_customer'));
COMMIT;
