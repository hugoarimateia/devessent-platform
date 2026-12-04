-- ==============================================================================
-- DEVESSENT PLATFORM — PHASE 02.3: MERCHANT CONNECTION, OAUTH PKCE & SCOPED WEBHOOKS
-- Migration aditiva compatível com Stage 1 (000016) e comutativa com Stage 2 (000017)
-- ==============================================================================
-- Regras críticas preservadas:
--   1. NÃO remove retail_payment_connections_tenant_id_key nem store_id_key
--      (migration 000017 continua deliberadamente adiada para o Gate 5).
--   2. NÃO altera as assinaturas existentes de get_retail_payment_connection_summary,
--      list_retail_payment_connections_summary ou create_retail_payment_session_tx (11 args).
--   3. Permite aplicação fora de ordem (000016 -> 000018 no Staging, depois 000017
--      via `--include-all`) e aplicação linear (000016 -> 000017 -> 000018).
-- ==============================================================================

-- 1. Evolução aditiva de public.retail_payment_connections (public_id, lifecycle OAuth & lease)
ALTER TABLE public.retail_payment_connections
  ADD COLUMN IF NOT EXISTS public_id TEXT,
  ADD COLUMN IF NOT EXISTS authorization_state TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS oauth_app_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS credential_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS refresh_lock_token TEXT NULL,
  ADD COLUMN IF NOT EXISTS refresh_lock_expires_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_token_refresh_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_refresh_attempt_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_refresh_error_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS revocation_source TEXT NULL;

UPDATE public.retail_payment_connections
   SET public_id = 'conn_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)
 WHERE public_id IS NULL;

ALTER TABLE public.retail_payment_connections
  ALTER COLUMN public_id SET DEFAULT ('conn_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
  ALTER COLUMN public_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'uq_retail_payment_connections_public_id'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT uq_retail_payment_connections_public_id UNIQUE (public_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_public_id'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_public_id
      CHECK (public_id ~ '^conn_[a-z0-9]{16,40}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_auth_state'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_auth_state
      CHECK (authorization_state IN (
        'manual',
        'authorized',
        'refresh_in_progress',
        'refresh_inconclusive',
        'reauthorization_required',
        'revoked_remote',
        'disconnected_local',
        'expired',
        'error',
        'archived'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_cred_version'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_cred_version
      CHECK (credential_version >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_revocation_source'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_revocation_source
      CHECK (revocation_source IS NULL OR revocation_source IN (
        'merchant_local',
        'admin_local',
        'provider_webhook',
        'provider_rejected'
      ));
  END IF;
END
$$;

-- Backfill seguro de authorization_state para registros pré-000018
UPDATE public.retail_payment_connections
   SET authorization_state = CASE
     WHEN status = 'archived' OR archived_at IS NOT NULL THEN 'archived'
     WHEN status = 'disconnected' THEN 'disconnected_local'
     WHEN status = 'expired' THEN 'expired'
     WHEN status = 'error' THEN 'error'
     WHEN connection_mode = 'oauth' AND status = 'connected' THEN 'authorized'
     ELSE 'manual'
   END
 WHERE authorization_state = 'manual'
   AND (status <> 'connected' OR connection_mode = 'oauth' OR archived_at IS NOT NULL);

-- Imutabilidade do identificador público de roteamento webhook (`public_id`)
CREATE OR REPLACE FUNCTION public.enforce_retail_payment_connection_immutable_public_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.public_id IS NOT NULL AND OLD.public_id IS DISTINCT FROM NEW.public_id THEN
    RAISE EXCEPTION 'IMMUTABLE_CONNECTION_PUBLIC_ID: O identificador público da conexão financeira é imutável.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_retail_payment_connections_immutable_public_id ON public.retail_payment_connections;
CREATE TRIGGER trg_retail_payment_connections_immutable_public_id
  BEFORE UPDATE ON public.retail_payment_connections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_retail_payment_connection_immutable_public_id();

CREATE INDEX IF NOT EXISTS idx_retail_payment_connections_oauth_seller
  ON public.retail_payment_connections (provider, environment, seller_account_id)
  WHERE connection_mode = 'oauth' AND archived_at IS NULL;

-- 2. Auditoria escopada em public.retail_payment_events (preservando deduplicação única)
ALTER TABLE public.retail_payment_events
  ADD COLUMN IF NOT EXISTS connection_id UUID NULL REFERENCES public.retail_payment_connections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS webhook_route_scope TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_events'::regclass
       AND conname = 'chk_retail_payment_events_route_scope'
  ) THEN
    ALTER TABLE public.retail_payment_events
      ADD CONSTRAINT chk_retail_payment_events_route_scope
      CHECK (webhook_route_scope IS NULL OR webhook_route_scope IN (
        'legacy_provider',
        'scoped_connection',
        'app_oauth_event',
        'internal'
      ));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_retail_payment_events_connection_created
  ON public.retail_payment_events (connection_id, created_at DESC)
  WHERE connection_id IS NOT NULL;

-- 3. Tabela durável de estados OAuth + PKCE single-use (`public.retail_payment_oauth_states`)
CREATE TABLE IF NOT EXISTS public.retail_payment_oauth_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  store_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('mercado_pago')),
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment = 'sandbox'),
  state_hash TEXT NOT NULL UNIQUE CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  nonce_hash TEXT NOT NULL UNIQUE CHECK (nonce_hash ~ '^[0-9a-f]{64}$'),
  code_challenge TEXT NOT NULL CHECK (length(code_challenge) BETWEEN 43 AND 128),
  code_verifier_encrypted TEXT NULL,
  redirect_uri TEXT NOT NULL,
  return_path TEXT NOT NULL DEFAULT '/dashboard/retail/pagamentos?tab=contas',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'consumed', 'expired', 'cancelled')),
  result_status TEXT NULL
    CHECK (result_status IS NULL OR result_status IN (
      'succeeded',
      'failed',
      'cancelled',
      'blocked_stage1',
      'blocked_sandbox',
      'mismatch'
    )),
  result_error_code TEXT NULL,
  connection_id UUID NULL REFERENCES public.retail_payment_connections(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_retail_oauth_states_store
    FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.retail_stores(id, tenant_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_retail_oauth_states_consumed
    CHECK ((status = 'consumed') = (consumed_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_retail_oauth_states_pending_exp
  ON public.retail_payment_oauth_states (expires_at)
  WHERE consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_retail_oauth_states_tenant_actor
  ON public.retail_payment_oauth_states (tenant_id, actor_user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_retail_payment_oauth_states_updated_at ON public.retail_payment_oauth_states;
CREATE TRIGGER trg_retail_payment_oauth_states_updated_at
  BEFORE UPDATE ON public.retail_payment_oauth_states
  FOR EACH ROW EXECUTE FUNCTION public.touch_retail_updated_at();

ALTER TABLE public.retail_payment_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_payment_oauth_states FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.retail_payment_oauth_states FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.retail_payment_oauth_states TO service_role;

-- 4. Atualizar deactivate_retail_payment_connection_tx mantendo assinatura exata de 000016
CREATE OR REPLACE FUNCTION public.deactivate_retail_payment_connection_tx(
  p_tenant_id UUID,
  p_connection_id UUID,
  p_mode TEXT,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_conn public.retail_payment_connections%ROWTYPE;
  v_next_status TEXT;
  v_next_auth_state TEXT;
  v_now TIMESTAMPTZ := now();
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Desativação transacional de conexão exclusiva de serviço autorizado.';
  END IF;

  IF p_mode NOT IN ('disconnect', 'archive') THEN
    RAISE EXCEPTION 'INVALID_DEACTIVATION_MODE: Modo de desativação inválido.';
  END IF;

  SELECT *
    INTO v_conn
    FROM public.retail_payment_connections
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONNECTION_NOT_FOUND: Conexão financeira não localizada.';
  END IF;

  IF p_mode = 'disconnect' AND (v_conn.status = 'archived' OR v_conn.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'CONNECTION_ALREADY_ARCHIVED: Conexão arquivada é registro histórico e não pode retornar ao estado desconectado.';
  END IF;

  UPDATE public.retail_payment_routing_configs
     SET pix_enabled = CASE WHEN pix_connection_id = p_connection_id THEN false ELSE pix_enabled END,
         pix_connection_id = CASE WHEN pix_connection_id = p_connection_id THEN NULL ELSE pix_connection_id END,
         card_enabled = CASE WHEN card_connection_id = p_connection_id THEN false ELSE card_enabled END,
         card_connection_id = CASE WHEN card_connection_id = p_connection_id THEN NULL ELSE card_connection_id END,
         hosted_checkout_enabled = CASE WHEN hosted_checkout_connection_id = p_connection_id THEN false ELSE hosted_checkout_enabled END,
         hosted_checkout_connection_id = CASE WHEN hosted_checkout_connection_id = p_connection_id THEN NULL ELSE hosted_checkout_connection_id END,
         updated_by_user_id = COALESCE(p_actor_user_id, updated_by_user_id),
         updated_at = v_now
   WHERE tenant_id = p_tenant_id
     AND (
       pix_connection_id = p_connection_id
       OR card_connection_id = p_connection_id
       OR hosted_checkout_connection_id = p_connection_id
     );

  v_next_status := CASE WHEN p_mode = 'archive' THEN 'archived' ELSE 'disconnected' END;
  v_next_auth_state := CASE WHEN p_mode = 'archive' THEN 'archived' ELSE 'disconnected_local' END;

  UPDATE public.retail_payment_connections
     SET status = v_next_status,
         authorization_state = v_next_auth_state,
         access_token_encrypted = NULL,
         refresh_token_encrypted = NULL,
         webhook_secret_encrypted = NULL,
         refresh_lock_token = NULL,
         refresh_lock_expires_at = NULL,
         disconnected_at = COALESCE(disconnected_at, v_now),
         revoked_at = COALESCE(revoked_at, v_now),
         revocation_source = COALESCE(revocation_source, 'merchant_local'),
         archived_at = CASE WHEN p_mode = 'archive' THEN COALESCE(archived_at, v_now) ELSE archived_at END,
         updated_at = v_now
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
  RETURNING * INTO v_conn;

  RETURN jsonb_build_object(
    'id', v_conn.id,
    'status', v_conn.status,
    'authorizationState', v_conn.authorization_state,
    'archivedAt', v_conn.archived_at,
    'disconnectedAt', v_conn.disconnected_at
  );
END;
$$;

-- 5. Nova RPC segura v2 para listar conexões com metadados OAuth (ZERO segredos)
CREATE OR REPLACE FUNCTION public.list_retail_payment_connections_v2_summary(
  p_tenant_id UUID
)
RETURNS TABLE (
  id UUID,
  public_id TEXT,
  tenant_id UUID,
  store_id UUID,
  provider TEXT,
  environment TEXT,
  status TEXT,
  authorization_state TEXT,
  connection_mode TEXT,
  key_version INTEGER,
  key_id TEXT,
  credential_version INTEGER,
  oauth_app_id TEXT,
  scopes TEXT[],
  capabilities_snapshot JSONB,
  seller_account_id TEXT,
  seller_account_label TEXT,
  public_key TEXT,
  token_expires_at TIMESTAMPTZ,
  last_token_refresh_at TIMESTAMPTZ,
  last_refresh_attempt_at TIMESTAMPTZ,
  last_refresh_error_code TEXT,
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revocation_source TEXT,
  last_verified_at TIMESTAMPTZ,
  last_error_code TEXT,
  archived_at TIMESTAMPTZ,
  has_refresh_token BOOLEAN,
  has_webhook_secret BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
#variable_conflict use_column
DECLARE
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_auth_uid UUID := auth.uid();
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role = 'anon' THEN
    RAISE EXCEPTION 'FORBIDDEN: Acesso anônimo não permitido.';
  END IF;

  IF v_auth_role = 'authenticated' THEN
    IF v_auth_uid IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Sessão inválida.';
    END IF;
    IF NOT (
      public.is_platform_admin(v_auth_uid)
      OR (
        public.is_tenant_active(p_tenant_id)
        AND public.has_tenant_role(p_tenant_id, v_auth_uid, ARRAY['owner', 'manager']::public.membership_role[])
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Sem permissão para listar conexões financeiras deste estabelecimento.';
    END IF;
  ELSIF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Contexto não autorizado.';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.public_id,
    c.tenant_id,
    c.store_id,
    c.provider,
    c.environment,
    c.status,
    c.authorization_state,
    c.connection_mode,
    c.key_version,
    c.key_id,
    c.credential_version,
    c.oauth_app_id,
    c.scopes,
    c.capabilities_snapshot,
    c.seller_account_id,
    c.seller_account_label,
    c.public_key,
    c.token_expires_at,
    c.last_token_refresh_at,
    c.last_refresh_attempt_at,
    c.last_refresh_error_code,
    c.connected_at,
    c.disconnected_at,
    c.revoked_at,
    c.revocation_source,
    c.last_verified_at,
    c.last_error_code,
    c.archived_at,
    (c.refresh_token_encrypted IS NOT NULL) AS has_refresh_token,
    (c.webhook_secret_encrypted IS NOT NULL) AS has_webhook_secret
  FROM public.retail_payment_connections c
  WHERE c.tenant_id = p_tenant_id
  ORDER BY
    (c.status = 'connected' AND c.archived_at IS NULL) DESC,
    c.created_at DESC;
END;
$$;

-- 6. Consumo atômico single-use do state OAuth (protegido contra replay e corrida)
CREATE OR REPLACE FUNCTION public.claim_retail_payment_oauth_state_tx(
  p_state_hash TEXT,
  p_actor_user_id UUID,
  p_expected_tenant_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row public.retail_payment_oauth_states%ROWTYPE;
  v_verifier TEXT;
  v_now TIMESTAMPTZ := now();
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Consumo de estado OAuth exclusivo de serviço autorizado.';
  END IF;

  SELECT *
    INTO v_row
    FROM public.retail_payment_oauth_states
   WHERE state_hash = p_state_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_NOT_FOUND'
    );
  END IF;

  IF v_row.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_CANCELLED',
      'id', v_row.id,
      'returnPath', v_row.return_path
    );
  END IF;

  IF v_row.status = 'consumed' OR v_row.consumed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_ALREADY_CONSUMED',
      'id', v_row.id,
      'returnPath', v_row.return_path
    );
  END IF;

  IF v_row.status = 'expired' OR v_row.expires_at <= v_now THEN
    UPDATE public.retail_payment_oauth_states
       SET status = 'expired',
           code_verifier_encrypted = NULL,
           updated_at = v_now
     WHERE id = v_row.id;

    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_EXPIRED',
      'id', v_row.id,
      'returnPath', v_row.return_path
    );
  END IF;

  -- Não consome o state legítimo caso outro usuário ou outro tenant o apresente por engano/ataque
  IF v_row.actor_user_id <> p_actor_user_id THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_ACTOR_MISMATCH',
      'id', v_row.id
    );
  END IF;

  IF p_expected_tenant_id IS NOT NULL AND v_row.tenant_id <> p_expected_tenant_id THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'OAUTH_STATE_TENANT_MISMATCH',
      'id', v_row.id
    );
  END IF;

  v_verifier := v_row.code_verifier_encrypted;

  UPDATE public.retail_payment_oauth_states
     SET status = 'consumed',
         consumed_at = v_now,
         code_verifier_encrypted = NULL,
         updated_at = v_now
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'claimed', true,
    'id', v_row.id,
    'tenantId', v_row.tenant_id,
    'storeId', v_row.store_id,
    'actorUserId', v_row.actor_user_id,
    'provider', v_row.provider,
    'environment', v_row.environment,
    'codeChallenge', v_row.code_challenge,
    'codeVerifierEncrypted', v_verifier,
    'redirectUri', v_row.redirect_uri,
    'returnPath', v_row.return_path
  );
END;
$$;

-- 7. Finalização / cancelamento auditável de um state OAuth
CREATE OR REPLACE FUNCTION public.finalize_retail_payment_oauth_state_tx(
  p_state_id UUID,
  p_result_status TEXT,
  p_error_code TEXT DEFAULT NULL,
  p_connection_id UUID DEFAULT NULL,
  p_mark_cancelled BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row public.retail_payment_oauth_states%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Finalização de estado OAuth exclusiva de serviço autorizado.';
  END IF;

  UPDATE public.retail_payment_oauth_states
     SET status = CASE
           WHEN p_mark_cancelled AND status = 'pending' THEN 'cancelled'
           ELSE status
         END,
         result_status = p_result_status,
         result_error_code = p_error_code,
         connection_id = COALESCE(p_connection_id, connection_id),
         code_verifier_encrypted = NULL,
         completed_at = COALESCE(completed_at, v_now),
         updated_at = v_now
   WHERE id = p_state_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('updated', false);
  END IF;

  RETURN jsonb_build_object(
    'updated', true,
    'id', v_row.id,
    'status', v_row.status,
    'resultStatus', v_row.result_status
  );
END;
$$;

-- 8. Limpeza segura de registros OAuth expirados/antigos (§8)
CREATE OR REPLACE FUNCTION public.purge_expired_retail_payment_oauth_states_tx(
  p_retention_hours INTEGER DEFAULT 24
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_deleted_count INTEGER := 0;
  v_safe_hours INTEGER := GREATEST(1, COALESCE(p_retention_hours, 24));
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Limpeza de estados OAuth exclusiva de serviço autorizado.';
  END IF;

  DELETE FROM public.retail_payment_oauth_states
   WHERE expires_at < (now() - make_interval(hours => v_safe_hours))
     AND (status <> 'pending' OR expires_at < (now() - interval '1 hour'));

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  RETURN v_deleted_count;
END;
$$;

-- 9. Lease durável e controle otimista de versão para renovação OAuth (§12)
CREATE OR REPLACE FUNCTION public.acquire_retail_payment_token_refresh_lease_tx(
  p_connection_id UUID,
  p_tenant_id UUID,
  p_lease_token TEXT,
  p_lease_seconds INTEGER DEFAULT 45
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_conn public.retail_payment_connections%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_lease_ttl INTEGER := LEAST(120, GREATEST(10, COALESCE(p_lease_seconds, 45)));
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Aquisição de lease de renovação exclusiva de serviço autorizado.';
  END IF;

  SELECT *
    INTO v_conn
    FROM public.retail_payment_connections
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'CONNECTION_NOT_FOUND'
    );
  END IF;

  IF v_conn.status = 'archived' OR v_conn.archived_at IS NOT NULL OR v_conn.status = 'disconnected' THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'CONNECTION_INACTIVE',
      'authorizationState', v_conn.authorization_state,
      'credentialVersion', v_conn.credential_version
    );
  END IF;

  IF v_conn.authorization_state = 'refresh_inconclusive' THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'REFRESH_INCONCLUSIVE_RECONNECT_REQUIRED',
      'authorizationState', v_conn.authorization_state,
      'credentialVersion', v_conn.credential_version
    );
  END IF;

  IF v_conn.authorization_state IN ('revoked_remote', 'reauthorization_required') THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'REAUTHORIZATION_REQUIRED',
      'authorizationState', v_conn.authorization_state,
      'credentialVersion', v_conn.credential_version
    );
  END IF;

  IF v_conn.refresh_token_encrypted IS NULL THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'MISSING_REFRESH_TOKEN',
      'authorizationState', v_conn.authorization_state,
      'credentialVersion', v_conn.credential_version
    );
  END IF;

  IF v_conn.refresh_lock_token IS NOT NULL
     AND v_conn.refresh_lock_expires_at IS NOT NULL
     AND v_conn.refresh_lock_expires_at > v_now THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'reason', 'REFRESH_IN_PROGRESS',
      'authorizationState', v_conn.authorization_state,
      'credentialVersion', v_conn.credential_version
    );
  END IF;

  UPDATE public.retail_payment_connections
     SET authorization_state = 'refresh_in_progress',
         refresh_lock_token = p_lease_token,
         refresh_lock_expires_at = v_now + make_interval(secs => v_lease_ttl),
         last_refresh_attempt_at = v_now,
         updated_at = v_now
   WHERE id = v_conn.id
     AND tenant_id = v_conn.tenant_id
  RETURNING * INTO v_conn;

  RETURN jsonb_build_object(
    'acquired', true,
    'id', v_conn.id,
    'storeId', v_conn.store_id,
    'provider', v_conn.provider,
    'environment', v_conn.environment,
    'sellerAccountId', v_conn.seller_account_id,
    'oauthAppId', v_conn.oauth_app_id,
    'credentialVersion', v_conn.credential_version,
    'accessTokenEncrypted', v_conn.access_token_encrypted,
    'refreshTokenEncrypted', v_conn.refresh_token_encrypted,
    'tokenExpiresAt', v_conn.token_expires_at
  );
END;
$$;

-- 10. Conclusão atômica com verificação de lease e versão (impede sobrescrita por resposta atrasada)
CREATE OR REPLACE FUNCTION public.complete_retail_payment_token_refresh_tx(
  p_connection_id UUID,
  p_tenant_id UUID,
  p_lease_token TEXT,
  p_expected_credential_version INTEGER,
  p_outcome TEXT,
  p_access_token_encrypted TEXT DEFAULT NULL,
  p_refresh_token_encrypted TEXT DEFAULT NULL,
  p_token_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_key_version INTEGER DEFAULT NULL,
  p_key_id TEXT DEFAULT NULL,
  p_scopes TEXT[] DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_conn public.retail_payment_connections%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Conclusão de renovação OAuth exclusiva de serviço autorizado.';
  END IF;

  IF p_outcome NOT IN ('succeeded', 'inconclusive', 'revoked', 'transient_pre_send') THEN
    RAISE EXCEPTION 'INVALID_REFRESH_OUTCOME: Resultado de renovação inválido.';
  END IF;

  SELECT *
    INTO v_conn
    FROM public.retail_payment_connections
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONNECTION_NOT_FOUND: Conexão financeira não localizada.';
  END IF;

  IF v_conn.refresh_lock_token IS DISTINCT FROM p_lease_token
     OR v_conn.credential_version <> p_expected_credential_version THEN
    RAISE EXCEPTION 'STALE_REFRESH_LEASE_OR_VERSION: Lease ou versão de credencial expirada/obsoleta; atualização descartada com segurança.';
  END IF;

  IF p_outcome = 'succeeded' THEN
    IF p_access_token_encrypted IS NULL THEN
      RAISE EXCEPTION 'MISSING_NEW_ACCESS_TOKEN: Novo access_token criptografado obrigatório para concluir renovação.';
    END IF;

    UPDATE public.retail_payment_connections
       SET status = 'connected',
           authorization_state = 'authorized',
           credential_version = v_conn.credential_version + 1,
           access_token_encrypted = p_access_token_encrypted,
           refresh_token_encrypted = COALESCE(p_refresh_token_encrypted, v_conn.refresh_token_encrypted),
           token_expires_at = p_token_expires_at,
           key_version = COALESCE(p_key_version, v_conn.key_version),
           key_id = COALESCE(p_key_id, v_conn.key_id),
           scopes = COALESCE(p_scopes, v_conn.scopes),
           last_token_refresh_at = v_now,
           last_verified_at = v_now,
           last_error_code = NULL,
           last_refresh_error_code = NULL,
           refresh_lock_token = NULL,
           refresh_lock_expires_at = NULL,
           disconnected_at = NULL,
           revoked_at = NULL,
           revocation_source = NULL,
           updated_at = v_now
     WHERE id = v_conn.id
       AND tenant_id = v_conn.tenant_id
    RETURNING * INTO v_conn;
  ELSIF p_outcome = 'inconclusive' THEN
    UPDATE public.retail_payment_connections
       SET authorization_state = 'refresh_inconclusive',
           last_refresh_error_code = COALESCE(p_error_code, 'REFRESH_INCONCLUSIVE'),
           last_error_code = COALESCE(p_error_code, 'REFRESH_INCONCLUSIVE'),
           refresh_lock_token = NULL,
           refresh_lock_expires_at = NULL,
           updated_at = v_now
     WHERE id = v_conn.id
       AND tenant_id = v_conn.tenant_id
    RETURNING * INTO v_conn;
  ELSIF p_outcome = 'revoked' THEN
    UPDATE public.retail_payment_connections
       SET status = CASE WHEN status = 'archived' THEN 'archived' ELSE 'expired' END,
           authorization_state = CASE WHEN status = 'archived' THEN 'archived' ELSE 'reauthorization_required' END,
           access_token_encrypted = NULL,
           refresh_token_encrypted = NULL,
           revoked_at = COALESCE(revoked_at, v_now),
           revocation_source = 'provider_rejected',
           last_refresh_error_code = COALESCE(p_error_code, 'OAUTH_REVOKED'),
           last_error_code = COALESCE(p_error_code, 'OAUTH_REVOKED'),
           refresh_lock_token = NULL,
           refresh_lock_expires_at = NULL,
           updated_at = v_now
     WHERE id = v_conn.id
       AND tenant_id = v_conn.tenant_id
    RETURNING * INTO v_conn;
  ELSE
    -- transient_pre_send (ex.: HTTP 429 explícito antes de rotação)
    UPDATE public.retail_payment_connections
       SET authorization_state = CASE
             WHEN status = 'connected' THEN 'authorized'
             WHEN status = 'archived' THEN 'archived'
             ELSE 'expired'
           END,
           last_refresh_error_code = COALESCE(p_error_code, 'REFRESH_TRANSIENT_PRE_SEND'),
           refresh_lock_token = NULL,
           refresh_lock_expires_at = NULL,
           updated_at = v_now
     WHERE id = v_conn.id
       AND tenant_id = v_conn.tenant_id
    RETURNING * INTO v_conn;
  END IF;

  RETURN jsonb_build_object(
    'id', v_conn.id,
    'status', v_conn.status,
    'authorizationState', v_conn.authorization_state,
    'credentialVersion', v_conn.credential_version,
    'tokenExpiresAt', v_conn.token_expires_at,
    'lastTokenRefreshAt', v_conn.last_token_refresh_at
  );
END;
$$;

-- 11. Marcação de revogação remota (webhook mp-connect application.deauthorized / 401/403)
CREATE OR REPLACE FUNCTION public.mark_retail_payment_connection_revoked_tx(
  p_tenant_id UUID,
  p_connection_id UUID,
  p_source TEXT DEFAULT 'provider_webhook',
  p_error_code TEXT DEFAULT 'OAUTH_DEAUTHORIZED'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_conn public.retail_payment_connections%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Marcação de revogação exclusiva de serviço autorizado.';
  END IF;

  IF p_source NOT IN ('merchant_local', 'admin_local', 'provider_webhook', 'provider_rejected') THEN
    RAISE EXCEPTION 'INVALID_REVOCATION_SOURCE: Origem de revogação inválida.';
  END IF;

  SELECT *
    INTO v_conn
    FROM public.retail_payment_connections
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONNECTION_NOT_FOUND: Conexão financeira não localizada.';
  END IF;

  -- Remove ponteiros ativos do roteamento sem apagar conexão nem pagamentos históricos
  UPDATE public.retail_payment_routing_configs
     SET pix_enabled = CASE WHEN pix_connection_id = p_connection_id THEN false ELSE pix_enabled END,
         pix_connection_id = CASE WHEN pix_connection_id = p_connection_id THEN NULL ELSE pix_connection_id END,
         card_enabled = CASE WHEN card_connection_id = p_connection_id THEN false ELSE card_enabled END,
         card_connection_id = CASE WHEN card_connection_id = p_connection_id THEN NULL ELSE card_connection_id END,
         hosted_checkout_enabled = CASE WHEN hosted_checkout_connection_id = p_connection_id THEN false ELSE hosted_checkout_enabled END,
         hosted_checkout_connection_id = CASE WHEN hosted_checkout_connection_id = p_connection_id THEN NULL ELSE hosted_checkout_connection_id END,
         updated_at = v_now
   WHERE tenant_id = p_tenant_id
     AND (
       pix_connection_id = p_connection_id
       OR card_connection_id = p_connection_id
       OR hosted_checkout_connection_id = p_connection_id
     );

  UPDATE public.retail_payment_connections
     SET status = CASE WHEN status = 'archived' THEN 'archived' ELSE 'disconnected' END,
         authorization_state = CASE
           WHEN status = 'archived' THEN 'archived'
           WHEN p_source = 'provider_webhook' THEN 'revoked_remote'
           ELSE 'reauthorization_required'
         END,
         access_token_encrypted = NULL,
         refresh_token_encrypted = NULL,
         refresh_lock_token = NULL,
         refresh_lock_expires_at = NULL,
         disconnected_at = COALESCE(disconnected_at, v_now),
         revoked_at = COALESCE(revoked_at, v_now),
         revocation_source = p_source,
         last_error_code = p_error_code,
         updated_at = v_now
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
  RETURNING * INTO v_conn;

  RETURN jsonb_build_object(
    'id', v_conn.id,
    'status', v_conn.status,
    'authorizationState', v_conn.authorization_state,
    'revokedAt', v_conn.revoked_at,
    'revocationSource', v_conn.revocation_source
  );
END;
$$;

-- 12. Privilégios explícitos e revogação estrita
REVOKE ALL ON FUNCTION public.list_retail_payment_connections_v2_summary(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_retail_payment_connections_v2_summary(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_retail_payment_oauth_state_tx(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_retail_payment_oauth_state_tx(TEXT, UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.finalize_retail_payment_oauth_state_tx(UUID, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_retail_payment_oauth_state_tx(UUID, TEXT, TEXT, UUID, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.purge_expired_retail_payment_oauth_states_tx(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_retail_payment_oauth_states_tx(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.acquire_retail_payment_token_refresh_lease_tx(UUID, UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_retail_payment_token_refresh_lease_tx(UUID, UUID, TEXT, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.complete_retail_payment_token_refresh_tx(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER, TEXT, TEXT[], TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_retail_payment_token_refresh_tx(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TIMESTAMPTZ, INTEGER, TEXT, TEXT[], TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.mark_retail_payment_connection_revoked_tx(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_retail_payment_connection_revoked_tx(UUID, UUID, TEXT, TEXT) TO service_role;
