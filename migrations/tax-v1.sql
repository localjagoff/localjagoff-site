-- LOCAL migration only. No automatic execution; existing production remains unchanged.
BEGIN;
CREATE TABLE IF NOT EXISTS tax_sales (
 key text PRIMARY KEY, order_id text NOT NULL, paid_at timestamptz NOT NULL,
 destination_state text NOT NULL CHECK(destination_state='PA'), order_day date NOT NULL, data jsonb NOT NULL, fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_sales_destination_period ON tax_sales(destination_state,order_day);
CREATE TABLE IF NOT EXISTS tax_adjustments (
 key text PRIMARY KEY, sale_key text NOT NULL REFERENCES tax_sales(key), occurred_at timestamptz NOT NULL,
 data jsonb NOT NULL, fingerprint text NOT NULL, recorded_by text
);
CREATE OR REPLACE FUNCTION tax_append_sale(payload jsonb,digest text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE existing text;
BEGIN
 INSERT INTO tax_sales(key,order_id,paid_at,destination_state,order_day,data,fingerprint)
 VALUES(payload->>'key',payload->>'orderId',(payload->>'paidAt')::timestamptz,payload->>'state',(payload->>'orderDay')::date,payload,digest)
 ON CONFLICT DO NOTHING;
 SELECT fingerprint INTO existing FROM tax_sales WHERE key=payload->>'key';
 IF existing IS DISTINCT FROM digest THEN RAISE EXCEPTION 'immutable_tax_sale_conflict'; END IF;
 RETURN payload->>'key';
END $$;
CREATE OR REPLACE FUNCTION tax_append_adjustment(payload jsonb,digest text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE existing text;
BEGIN
 INSERT INTO tax_adjustments(key,sale_key,occurred_at,data,fingerprint)
 VALUES(payload->>'key',payload->>'saleKey',(payload->>'occurredAt')::timestamptz,payload,digest) ON CONFLICT DO NOTHING;
 SELECT fingerprint INTO existing FROM tax_adjustments WHERE key=payload->>'key';
 IF existing IS DISTINCT FROM digest THEN RAISE EXCEPTION 'immutable_tax_adjustment_conflict'; END IF;
 RETURN payload->>'key';
END $$;
CREATE TABLE IF NOT EXISTS tax_checkout_quotes (
  key text PRIMARY KEY,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION tax_save_checkout_quote(p_key text, p_data jsonb)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO tax_checkout_quotes(key,data) VALUES(p_key,p_data) ON CONFLICT DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM tax_checkout_quotes WHERE key=p_key AND data=p_data) THEN
    RAISE EXCEPTION 'Tax checkout quote identity conflict';
  END IF;
  RETURN p_key;
END;
$$;
CREATE OR REPLACE FUNCTION tax_record_verified_refund(p_payload jsonb,p_digest text,p_expected jsonb,p_actor text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE actual jsonb; existing jsonb;
BEGIN
  PERFORM 1 FROM tax_sales WHERE key=p_payload->>'saleKey' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing original tax sale'; END IF;
  SELECT data INTO existing FROM tax_adjustments WHERE key=p_payload->>'key';
  IF existing IS NOT NULL THEN
    IF existing IS DISTINCT FROM p_payload THEN RAISE EXCEPTION 'Refund identity conflict'; END IF;
    RETURN p_payload->>'key';
  END IF;
  SELECT coalesce(jsonb_agg(key ORDER BY key),'[]'::jsonb) INTO actual FROM tax_adjustments WHERE sale_key=p_payload->>'saleKey';
  IF actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'Refund state changed; refresh and retry'; END IF;
  PERFORM tax_append_adjustment(p_payload,p_digest);
  UPDATE tax_adjustments SET recorded_by=p_actor WHERE key=p_payload->>'key';
  RETURN p_payload->>'key';
END;
$$;

COMMIT;
