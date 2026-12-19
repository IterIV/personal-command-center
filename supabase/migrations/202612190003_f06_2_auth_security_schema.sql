-- Migration: 202612190003_f06_2_auth_security_schema.sql
-- Scope: F06.2 — Security schema (public.app_sessions, public.auth_rate_limits)
-- Reference: F06.2-A REV01 (§2.1, §2.2, §2.3, §5.1)
-- Notes:
--   - Completes the approved 5-table architecture (preserves F06.1 folders, tasks, events).
--   - Does NOT store plaintext PIN, APP_PIN_HASH, raw session tokens, or raw client IPs.
--   - Enables RLS and revokes all access from PUBLIC, anon, and authenticated.
--   - Runtime role grants and RLS policies are applied separately in migration 0004.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Security Tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.app_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  pin_fingerprint text NOT NULL,
  remember_me boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  revoke_reason text NULL,
  user_agent_summary text NOT NULL DEFAULT '',
  CONSTRAINT app_sessions_token_hash_hex_check
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT app_sessions_pin_fingerprint_hex_check
    CHECK (pin_fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT app_sessions_expires_after_created_check
    CHECK (expires_at > created_at),
  CONSTRAINT app_sessions_absolute_gte_expires_check
    CHECK (absolute_expires_at >= expires_at),
  CONSTRAINT app_sessions_revoke_reason_check
    CHECK (
      revoke_reason IS NULL
      OR revoke_reason IN ('logout', 'logout_all', 'pin_rotated', 'admin_revoke')
    ),
  CONSTRAINT app_sessions_revoked_consistency_check
    CHECK (
      (revoked_at IS NULL AND revoke_reason IS NULL)
      OR
      (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)
    ),
  CONSTRAINT app_sessions_user_agent_summary_length_check
    CHECK (char_length(user_agent_summary) <= 160)
);

CREATE TABLE public.auth_rate_limits (
  bucket_key text PRIMARY KEY,
  scope text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_failed_at timestamptz NULL,
  locked_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT auth_rate_limits_scope_check
    CHECK (scope IN ('global', 'ip')),
  CONSTRAINT auth_rate_limits_bucket_key_format_check
    CHECK (bucket_key = 'global:pin_login' OR bucket_key ~ '^ip:[0-9a-f]{64}$'),
  CONSTRAINT auth_rate_limits_scope_bucket_consistency_check
    CHECK (
      (scope = 'global' AND bucket_key = 'global:pin_login')
      OR
      (scope = 'ip' AND bucket_key LIKE 'ip:%')
    ),
  CONSTRAINT auth_rate_limits_failed_attempts_non_negative_check
    CHECK (failed_attempts >= 0)
);

-- ---------------------------------------------------------------------------
-- 2. Trigger Functions (Strict Immutability, No Revival, Auto updated_at)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_app_sessions_invariants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Column "id" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.token_hash IS DISTINCT FROM OLD.token_hash THEN
    RAISE EXCEPTION 'Column "token_hash" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.pin_fingerprint IS DISTINCT FROM OLD.pin_fingerprint THEN
    RAISE EXCEPTION 'Column "pin_fingerprint" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.remember_me IS DISTINCT FROM OLD.remember_me THEN
    RAISE EXCEPTION 'Column "remember_me" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Column "created_at" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.absolute_expires_at IS DISTINCT FROM OLD.absolute_expires_at THEN
    RAISE EXCEPTION 'Column "absolute_expires_at" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.revoked_at IS NOT NULL THEN
    IF NEW.revoked_at IS NULL OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
      RAISE EXCEPTION 'A revoked session cannot be revived or have its revoked_at altered.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.revoke_reason IS DISTINCT FROM OLD.revoke_reason THEN
      RAISE EXCEPTION 'Column "revoke_reason" cannot be altered after revocation.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'A revoked session cannot have its expires_at extended or altered.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.expires_at < OLD.expires_at THEN
    RAISE EXCEPTION 'Column "expires_at" cannot move backwards.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.last_seen_at < OLD.last_seen_at THEN
    RAISE EXCEPTION 'Column "last_seen_at" cannot move backwards.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_auth_rate_limits_invariants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.bucket_key IS DISTINCT FROM OLD.bucket_key THEN
    RAISE EXCEPTION 'Column "bucket_key" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.scope IS DISTINCT FROM OLD.scope THEN
    RAISE EXCEPTION 'Column "scope" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Column "created_at" is immutable and cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

-- Revoke default PUBLIC/anon/authenticated EXECUTE on trigger functions (REV01 §2.3)
REVOKE ALL ON FUNCTION public.enforce_app_sessions_invariants() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_auth_rate_limits_invariants() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.enforce_app_sessions_invariants() FROM anon;
    REVOKE ALL ON FUNCTION public.enforce_auth_rate_limits_invariants() FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.enforce_app_sessions_invariants() FROM authenticated;
    REVOKE ALL ON FUNCTION public.enforce_auth_rate_limits_invariants() FROM authenticated;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER trg_app_sessions_invariants
  BEFORE UPDATE ON public.app_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_app_sessions_invariants();

CREATE TRIGGER trg_auth_rate_limits_invariants
  BEFORE UPDATE ON public.auth_rate_limits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_auth_rate_limits_invariants();

-- ---------------------------------------------------------------------------
-- 4. Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX idx_app_sessions_active_expires
  ON public.app_sessions (expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX idx_auth_rate_limits_locked_until
  ON public.auth_rate_limits (locked_until)
  WHERE locked_until IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Row Level Security & Revoke Default Public/Client Access
-- ---------------------------------------------------------------------------

ALTER TABLE public.app_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_sessions FROM PUBLIC;
REVOKE ALL ON TABLE public.auth_rate_limits FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.app_sessions FROM anon;
    REVOKE ALL ON TABLE public.auth_rate_limits FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.app_sessions FROM authenticated;
    REVOKE ALL ON TABLE public.auth_rate_limits FROM authenticated;
  END IF;
END;
$$;

COMMIT;
