-- ==============================================================================
-- DEVESSENT PLATFORM — PHASE 02.2: PAYMENT HUB CORE (STAGE 1: EXPAND)
-- Migration aditiva compatível com o Worker publicado e734b5d (Expand-and-Contract)
-- ==============================================================================
-- Preserva temporariamente retail_payment_connections_tenant_id_key e
-- retail_payment_connections_store_id_key para que o Worker e734b5d continue
-- operando sem downtime até a troca para o Worker da Phase 02.2 e aplicação
-- subsequente da migration Stage 2 (20260301000017).
--
-- Entregas:
--   1. Evolução aditiva de public.retail_payment_connections:
--      connection_mode, key_version, key_id, capabilities_snapshot, last_error_code,
--      archived_at, status 'archived', e constraints compostas multiempresa.
--   2. Proteção histórica e integridade referencial em public.retail_payments:
--      FOREIGN KEY composta ON DELETE RESTRICT + trigger de imutabilidade de vínculo.
--   3. Fonte única de verdade para roteamento por modalidade:
--      public.retail_payment_routing_configs com RLS + FORCE ROW LEVEL SECURITY e FKs compostas.
--   4. RPCs SECURITY DEFINER com search_path travado e autorização estrita por papel.
--   5. Compatibilidade integral de get_retail_payment_connection_summary e
--      create_retail_payment_session_tx (mesmas assinaturas de 000014).
-- ==============================================================================

-- 1. Garantir unicidade composta (id, tenant_id) em retail_stores para FK multiempresa composta
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_stores'::regclass
       AND conname = 'uq_retail_stores_id_tenant'
  ) THEN
    ALTER TABLE public.retail_stores
      ADD CONSTRAINT uq_retail_stores_id_tenant UNIQUE (id, tenant_id);
  END IF;
END
$$;

-- 2. Evolução aditiva de public.retail_payment_connections (§10, §13, §16, §18)
ALTER TABLE public.retail_payment_connections
  ADD COLUMN IF NOT EXISTS connection_mode TEXT NOT NULL DEFAULT 'manual'
    CHECK (connection_mode IN ('manual', 'oauth')),
  ADD COLUMN IF NOT EXISTS key_version INTEGER NOT NULL DEFAULT 1
    CHECK (key_version >= 1),
  ADD COLUMN IF NOT EXISTS key_id TEXT NOT NULL DEFAULT 'k1',
  ADD COLUMN IF NOT EXISTS capabilities_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_error_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;

-- Expandir CHECK de status de forma idempotente para incluir 'archived' (§13)
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT c.conname
    INTO v_conname
    FROM pg_constraint c
   WHERE c.conrelid = 'public.retail_payment_connections'::regclass
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) ILIKE '%status%'
     AND pg_get_constraintdef(c.oid) ILIKE '%connected%'
     AND c.conname <> 'chk_retail_payment_connections_status'
   LIMIT 1;

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.retail_payment_connections DROP CONSTRAINT %I', v_conname);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_status'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_status
      CHECK (status IN ('connected', 'disconnected', 'expired', 'error', 'archived'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'chk_retail_payment_connections_archived_consistency'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT chk_retail_payment_connections_archived_consistency
      CHECK ((status = 'archived') = (archived_at IS NOT NULL));
  END IF;
END
$$;

-- Constraints compostas multiempresa sobre retail_payment_connections (§18)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'uq_retail_payment_connections_scope_env'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT uq_retail_payment_connections_scope_env
      UNIQUE (id, tenant_id, store_id, environment);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payment_connections'::regclass
       AND conname = 'uq_retail_payment_connections_full_binding'
  ) THEN
    ALTER TABLE public.retail_payment_connections
      ADD CONSTRAINT uq_retail_payment_connections_full_binding
      UNIQUE (id, tenant_id, store_id, provider, environment);
  END IF;
END
$$;

-- 3. Proteção histórica e integridade multiempresa em public.retail_payments (§12, §13, §18)
-- Backfill seguro de eventual pagamento sem connection_id caso exista conexão correspondente inequívoca
UPDATE public.retail_payments p
   SET connection_id = c.id
  FROM public.retail_payment_connections c
 WHERE p.connection_id IS NULL
   AND c.tenant_id = p.tenant_id
   AND c.store_id = p.store_id
   AND c.provider = p.provider
   AND c.environment = p.environment;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payments'::regclass
       AND conname = 'retail_payments_connection_id_fkey'
  ) THEN
    ALTER TABLE public.retail_payments
      DROP CONSTRAINT retail_payments_connection_id_fkey;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.retail_payments'::regclass
       AND conname = 'fk_retail_payments_connection_binding'
  ) THEN
    ALTER TABLE public.retail_payments
      ADD CONSTRAINT fk_retail_payments_connection_binding
      FOREIGN KEY (connection_id, tenant_id, store_id, provider, environment)
      REFERENCES public.retail_payment_connections(id, tenant_id, store_id, provider, environment)
      ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_retail_payments_connection_id
  ON public.retail_payments (connection_id, created_at DESC)
  WHERE connection_id IS NOT NULL;

-- Imutabilidade do vínculo histórico após a criação do pagamento (§12)
CREATE OR REPLACE FUNCTION public.enforce_retail_payment_immutable_binding()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.store_id IS DISTINCT FROM NEW.store_id
     OR OLD.provider IS DISTINCT FROM NEW.provider
     OR OLD.environment IS DISTINCT FROM NEW.environment
     OR OLD.seller_account_id IS DISTINCT FROM NEW.seller_account_id THEN
    RAISE EXCEPTION 'IMMUTABLE_PAYMENT_BINDING: Identidade financeira de pagamento histórico não pode ser alterada retroativamente.';
  END IF;

  IF OLD.connection_id IS NOT NULL AND OLD.connection_id IS DISTINCT FROM NEW.connection_id THEN
    RAISE EXCEPTION 'IMMUTABLE_PAYMENT_BINDING: O campo connection_id de um pagamento histórico é imutável.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_retail_payments_immutable_binding ON public.retail_payments;
CREATE TRIGGER trg_retail_payments_immutable_binding
  BEFORE UPDATE ON public.retail_payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_retail_payment_immutable_binding();

-- Preservação da identidade comercial da conexão quando já existem pagamentos vinculados (§11)
CREATE OR REPLACE FUNCTION public.enforce_retail_payment_connection_immutable_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.seller_account_id IS NOT NULL AND (
    OLD.seller_account_id IS DISTINCT FROM NEW.seller_account_id
    OR OLD.provider IS DISTINCT FROM NEW.provider
    OR OLD.environment IS DISTINCT FROM NEW.environment
    OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
    OR OLD.store_id IS DISTINCT FROM NEW.store_id
  ) THEN
    IF EXISTS (
      SELECT 1
        FROM public.retail_payments p
       WHERE p.connection_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'IMMUTABLE_CONNECTION_IDENTITY: Não é permitido alterar a conta recebedora ou provedor de uma conexão que possui pagamentos históricos. Arquive a conexão anterior e crie uma nova conexão.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_retail_payment_connections_immutable_identity ON public.retail_payment_connections;
CREATE TRIGGER trg_retail_payment_connections_immutable_identity
  BEFORE UPDATE ON public.retail_payment_connections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_retail_payment_connection_immutable_identity();

-- 4. Fonte única de verdade para roteamento por modalidade: public.retail_payment_routing_configs (§11, §18)
CREATE TABLE IF NOT EXISTS public.retail_payment_routing_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  store_id UUID NOT NULL UNIQUE,
  environment TEXT NOT NULL DEFAULT 'sandbox'
    CHECK (environment = 'sandbox'),
  pix_connection_id UUID NULL,
  card_connection_id UUID NULL,
  hosted_checkout_connection_id UUID NULL,
  pix_enabled BOOLEAN NOT NULL DEFAULT false,
  card_enabled BOOLEAN NOT NULL DEFAULT false,
  hosted_checkout_enabled BOOLEAN NOT NULL DEFAULT true,
  max_installments INTEGER NOT NULL DEFAULT 1
    CHECK (max_installments >= 1 AND max_installments <= 21),
  interest_payer_policy TEXT NOT NULL DEFAULT 'buyer_pays'
    CHECK (interest_payer_policy IN ('buyer_pays', 'merchant_absorbs')),
  installments_without_interest_max INTEGER NOT NULL DEFAULT 1
    CHECK (installments_without_interest_max >= 1 AND installments_without_interest_max <= max_installments),
  updated_by_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_routing_pix_connection_required
    CHECK (NOT pix_enabled OR pix_connection_id IS NOT NULL),
  CONSTRAINT chk_routing_card_connection_required
    CHECK (NOT card_enabled OR card_connection_id IS NOT NULL),
  CONSTRAINT chk_routing_hosted_connection_required
    CHECK (NOT hosted_checkout_enabled OR hosted_checkout_connection_id IS NOT NULL),
  CONSTRAINT fk_retail_payment_routing_store
    FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.retail_stores(id, tenant_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_retail_payment_routing_pix_conn
    FOREIGN KEY (pix_connection_id, tenant_id, store_id, environment)
    REFERENCES public.retail_payment_connections(id, tenant_id, store_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT fk_retail_payment_routing_card_conn
    FOREIGN KEY (card_connection_id, tenant_id, store_id, environment)
    REFERENCES public.retail_payment_connections(id, tenant_id, store_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT fk_retail_payment_routing_hosted_conn
    FOREIGN KEY (hosted_checkout_connection_id, tenant_id, store_id, environment)
    REFERENCES public.retail_payment_connections(id, tenant_id, store_id, environment)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_retail_payment_routing_tenant
  ON public.retail_payment_routing_configs (tenant_id, store_id);

DROP TRIGGER IF EXISTS trg_retail_payment_routing_configs_updated_at ON public.retail_payment_routing_configs;
CREATE TRIGGER trg_retail_payment_routing_configs_updated_at
  BEFORE UPDATE ON public.retail_payment_routing_configs
  FOR EACH ROW EXECUTE FUNCTION public.touch_retail_updated_at();

ALTER TABLE public.retail_payment_routing_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_payment_routing_configs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS retail_payment_routing_tenant_select ON public.retail_payment_routing_configs;
CREATE POLICY retail_payment_routing_tenant_select ON public.retail_payment_routing_configs
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin(auth.uid())
    OR (
      public.is_tenant_active(tenant_id)
      AND public.has_tenant_role(tenant_id, auth.uid(), ARRAY['owner', 'manager']::public.membership_role[])
    )
  );

-- Backfill seguro de roteamento inicial para conexões ativas existentes
INSERT INTO public.retail_payment_routing_configs (
  tenant_id,
  store_id,
  environment,
  hosted_checkout_connection_id,
  pix_enabled,
  card_enabled,
  hosted_checkout_enabled
)
SELECT
  c.tenant_id,
  c.store_id,
  c.environment,
  c.id,
  false,
  false,
  true
FROM public.retail_payment_connections c
WHERE c.status = 'connected'
  AND c.archived_at IS NULL
ON CONFLICT (store_id) DO NOTHING;

-- 5. Atualizar get_retail_payment_connection_summary preservando contrato exato de retorno da 000014
CREATE OR REPLACE FUNCTION public.get_retail_payment_connection_summary(
  p_tenant_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  store_id UUID,
  provider TEXT,
  environment TEXT,
  status TEXT,
  seller_account_id TEXT,
  seller_account_label TEXT,
  public_key TEXT,
  token_expires_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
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
      RAISE EXCEPTION 'FORBIDDEN: Sem permissão para consultar conexão financeira deste estabelecimento.';
    END IF;
  ELSIF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Contexto não autorizado.';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.tenant_id,
    c.store_id,
    c.provider,
    c.environment,
    c.status,
    c.seller_account_id,
    c.seller_account_label,
    c.public_key,
    c.token_expires_at,
    c.connected_at,
    c.disconnected_at,
    c.last_verified_at
  FROM public.retail_payment_connections c
  WHERE c.tenant_id = p_tenant_id
  ORDER BY
    (c.status = 'connected' AND c.archived_at IS NULL) DESC,
    (c.archived_at IS NULL) DESC,
    c.connected_at DESC NULLS LAST,
    c.updated_at DESC
  LIMIT 1;
END;
$$;

-- 6. RPC segura para listar todas as conexões da empresa sem expor *_encrypted (§10, §17, §18)
CREATE OR REPLACE FUNCTION public.list_retail_payment_connections_summary(
  p_tenant_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  store_id UUID,
  provider TEXT,
  environment TEXT,
  status TEXT,
  connection_mode TEXT,
  key_version INTEGER,
  key_id TEXT,
  capabilities_snapshot JSONB,
  seller_account_id TEXT,
  seller_account_label TEXT,
  public_key TEXT,
  token_expires_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_error_code TEXT,
  archived_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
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
    c.tenant_id,
    c.store_id,
    c.provider,
    c.environment,
    c.status,
    c.connection_mode,
    c.key_version,
    c.key_id,
    c.capabilities_snapshot,
    c.seller_account_id,
    c.seller_account_label,
    c.public_key,
    c.token_expires_at,
    c.connected_at,
    c.disconnected_at,
    c.last_verified_at,
    c.last_error_code,
    c.archived_at
  FROM public.retail_payment_connections c
  WHERE c.tenant_id = p_tenant_id
  ORDER BY
    (c.status = 'connected' AND c.archived_at IS NULL) DESC,
    c.created_at DESC;
END;
$$;

-- 7. RPC segura para leitura do roteamento financeiro (§11, §17)
CREATE OR REPLACE FUNCTION public.get_retail_payment_routing_config(
  p_tenant_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  store_id UUID,
  environment TEXT,
  pix_connection_id UUID,
  card_connection_id UUID,
  hosted_checkout_connection_id UUID,
  pix_enabled BOOLEAN,
  card_enabled BOOLEAN,
  hosted_checkout_enabled BOOLEAN,
  max_installments INTEGER,
  interest_payer_policy TEXT,
  installments_without_interest_max INTEGER,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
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
      RAISE EXCEPTION 'FORBIDDEN: Sem permissão para consultar o roteamento financeiro.';
    END IF;
  ELSIF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Contexto não autorizado.';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.tenant_id,
    r.store_id,
    r.environment,
    r.pix_connection_id,
    r.card_connection_id,
    r.hosted_checkout_connection_id,
    r.pix_enabled,
    r.card_enabled,
    r.hosted_checkout_enabled,
    r.max_installments,
    r.interest_payer_policy,
    r.installments_without_interest_max,
    r.updated_at
  FROM public.retail_payment_routing_configs r
  WHERE r.tenant_id = p_tenant_id
  LIMIT 1;
END;
$$;

-- 8. RPC segura para atualização de roteamento financeiro restrita a owner + platform_admin (§11, §17, §18)
CREATE OR REPLACE FUNCTION public.upsert_retail_payment_routing_config(
  p_tenant_id UUID,
  p_pix_connection_id UUID DEFAULT NULL,
  p_card_connection_id UUID DEFAULT NULL,
  p_hosted_checkout_connection_id UUID DEFAULT NULL,
  p_pix_enabled BOOLEAN DEFAULT false,
  p_card_enabled BOOLEAN DEFAULT false,
  p_hosted_checkout_enabled BOOLEAN DEFAULT true,
  p_max_installments INTEGER DEFAULT 1,
  p_interest_payer_policy TEXT DEFAULT 'buyer_pays',
  p_installments_without_interest_max INTEGER DEFAULT 1,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  store_id UUID,
  environment TEXT,
  pix_connection_id UUID,
  card_connection_id UUID,
  hosted_checkout_connection_id UUID,
  pix_enabled BOOLEAN,
  card_enabled BOOLEAN,
  hosted_checkout_enabled BOOLEAN,
  max_installments INTEGER,
  interest_payer_policy TEXT,
  installments_without_interest_max INTEGER,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
#variable_conflict use_column
DECLARE
  v_store_id UUID;
  v_effective_actor_id UUID;
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_auth_uid UUID := auth.uid();
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
  v_conn public.retail_payment_connections%ROWTYPE;
BEGIN
  IF v_auth_role = 'anon' THEN
    RAISE EXCEPTION 'FORBIDDEN: Chamadas anônimas não podem alterar roteamento financeiro.';
  END IF;

  IF v_auth_role = 'authenticated' THEN
    IF v_auth_uid IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Sessão inválida.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id <> v_auth_uid THEN
      RAISE EXCEPTION 'FORBIDDEN: Identidade do ator diverge da sessão autenticada.';
    END IF;
    v_effective_actor_id := v_auth_uid;
  ELSIF v_auth_role = 'service_role' OR v_is_direct_admin_session THEN
    v_effective_actor_id := COALESCE(v_auth_uid, p_actor_user_id);
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Contexto não autorizado.';
  END IF;

  IF NOT public.is_tenant_active(p_tenant_id) THEN
    RAISE EXCEPTION 'TENANT_SUSPENDED: Estabelecimento suspenso não pode alterar roteamento financeiro.';
  END IF;

  IF v_auth_role = 'authenticated' OR v_effective_actor_id IS NOT NULL THEN
    IF NOT (
      public.has_tenant_role(p_tenant_id, v_effective_actor_id, ARRAY['owner']::public.membership_role[])
      OR public.is_platform_admin(v_effective_actor_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas proprietário (owner) ou Platform Admin podem alterar o roteamento financeiro.';
    END IF;
  END IF;

  SELECT s.id
    INTO v_store_id
    FROM public.retail_stores s
   WHERE s.tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STORE_NOT_FOUND: Loja Retail não encontrada.';
  END IF;

  IF p_pix_connection_id IS NOT NULL THEN
    SELECT *
      INTO v_conn
      FROM public.retail_payment_connections c
     WHERE c.id = p_pix_connection_id
       AND c.tenant_id = p_tenant_id
       AND c.store_id = v_store_id
       AND c.environment = 'sandbox'
       AND c.status = 'connected'
       AND c.archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ROUTING_INVALID_PIX_CONNECTION: Conexão Pix inválida, inativa ou pertencente a outra empresa/loja.';
    END IF;
  END IF;

  IF p_card_connection_id IS NOT NULL THEN
    SELECT *
      INTO v_conn
      FROM public.retail_payment_connections c
     WHERE c.id = p_card_connection_id
       AND c.tenant_id = p_tenant_id
       AND c.store_id = v_store_id
       AND c.environment = 'sandbox'
       AND c.status = 'connected'
       AND c.archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ROUTING_INVALID_CARD_CONNECTION: Conexão Cartão inválida, inativa ou pertencente a outra empresa/loja.';
    END IF;
  END IF;

  IF p_hosted_checkout_connection_id IS NOT NULL THEN
    SELECT *
      INTO v_conn
      FROM public.retail_payment_connections c
     WHERE c.id = p_hosted_checkout_connection_id
       AND c.tenant_id = p_tenant_id
       AND c.store_id = v_store_id
       AND c.environment = 'sandbox'
       AND c.status = 'connected'
       AND c.archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ROUTING_INVALID_HOSTED_CONNECTION: Conexão Checkout Hospedado inválida, inativa ou pertencente a outra empresa/loja.';
    END IF;
  END IF;

  RETURN QUERY
  INSERT INTO public.retail_payment_routing_configs (
    tenant_id,
    store_id,
    environment,
    pix_connection_id,
    card_connection_id,
    hosted_checkout_connection_id,
    pix_enabled,
    card_enabled,
    hosted_checkout_enabled,
    max_installments,
    interest_payer_policy,
    installments_without_interest_max,
    updated_by_user_id
  ) VALUES (
    p_tenant_id,
    v_store_id,
    'sandbox',
    p_pix_connection_id,
    p_card_connection_id,
    p_hosted_checkout_connection_id,
    p_pix_enabled,
    p_card_enabled,
    p_hosted_checkout_enabled,
    p_max_installments,
    p_interest_payer_policy,
    p_installments_without_interest_max,
    v_effective_actor_id
  )
  ON CONFLICT (store_id)
  DO UPDATE SET
    pix_connection_id = EXCLUDED.pix_connection_id,
    card_connection_id = EXCLUDED.card_connection_id,
    hosted_checkout_connection_id = EXCLUDED.hosted_checkout_connection_id,
    pix_enabled = EXCLUDED.pix_enabled,
    card_enabled = EXCLUDED.card_enabled,
    hosted_checkout_enabled = EXCLUDED.hosted_checkout_enabled,
    max_installments = EXCLUDED.max_installments,
    interest_payer_policy = EXCLUDED.interest_payer_policy,
    installments_without_interest_max = EXCLUDED.installments_without_interest_max,
    updated_by_user_id = EXCLUDED.updated_by_user_id,
    updated_at = now()
  RETURNING
    retail_payment_routing_configs.id,
    retail_payment_routing_configs.tenant_id,
    retail_payment_routing_configs.store_id,
    retail_payment_routing_configs.environment,
    retail_payment_routing_configs.pix_connection_id,
    retail_payment_routing_configs.card_connection_id,
    retail_payment_routing_configs.hosted_checkout_connection_id,
    retail_payment_routing_configs.pix_enabled,
    retail_payment_routing_configs.card_enabled,
    retail_payment_routing_configs.hosted_checkout_enabled,
    retail_payment_routing_configs.max_installments,
    retail_payment_routing_configs.interest_payer_policy,
    retail_payment_routing_configs.installments_without_interest_max,
    retail_payment_routing_configs.updated_at;
END;
$$;

-- 9. RPC transacional para desativação/arquivamento seguro de conexão preservando histórico (§13)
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

  -- Remove ponteiros ativos do roteamento sem excluir a linha da conexão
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

  UPDATE public.retail_payment_connections
     SET status = v_next_status,
         access_token_encrypted = NULL,
         refresh_token_encrypted = NULL,
         webhook_secret_encrypted = NULL,
         disconnected_at = COALESCE(disconnected_at, v_now),
         archived_at = CASE WHEN p_mode = 'archive' THEN COALESCE(archived_at, v_now) ELSE archived_at END,
         updated_at = v_now
   WHERE id = p_connection_id
     AND tenant_id = p_tenant_id
  RETURNING * INTO v_conn;

  RETURN jsonb_build_object(
    'id', v_conn.id,
    'status', v_conn.status,
    'archivedAt', v_conn.archived_at,
    'disconnectedAt', v_conn.disconnected_at
  );
END;
$$;

-- 10. Atualizar create_retail_payment_session_tx mantendo assinatura exata de 11 parâmetros
CREATE OR REPLACE FUNCTION public.create_retail_payment_session_tx(
  p_tenant_id UUID,
  p_order_id UUID,
  p_provider TEXT,
  p_seller_account_id TEXT,
  p_external_preference_id TEXT,
  p_external_reference TEXT,
  p_checkout_url TEXT,
  p_idempotency_key TEXT,
  p_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_payer_email_masked TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_order public.retail_orders%ROWTYPE;
  v_conn public.retail_payment_connections%ROWTYPE;
  v_payment public.retail_payments%ROWTYPE;
  v_attempt public.retail_payment_attempts%ROWTYPE;
  v_next_attempt_num INTEGER;
  v_expected_total INTEGER;
  v_auth_role TEXT := NULLIF(auth.role(), '');
  v_jwt_claims TEXT := NULLIF(current_setting('request.jwt.claims', true), '');
  v_is_direct_admin_session BOOLEAN := (
    v_auth_role IS NULL
    AND v_jwt_claims IS NULL
    AND session_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF v_auth_role IS DISTINCT FROM 'service_role' AND NOT v_is_direct_admin_session THEN
    RAISE EXCEPTION 'FORBIDDEN: Criação transacional de sessão financeira exclusiva de serviço autorizado.';
  END IF;

  IF NOT public.is_tenant_active(p_tenant_id) THEN
    RAISE EXCEPTION 'TENANT_SUSPENDED: Estabelecimento suspenso não pode iniciar pagamentos.';
  END IF;

  SELECT *
    INTO v_order
    FROM public.retail_orders
   WHERE id = p_order_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Pedido não encontrado para este estabelecimento.';
  END IF;

  IF v_order.status NOT IN ('confirmed', 'preparing', 'ready') THEN
    RAISE EXCEPTION 'ORDER_NOT_CONFIRMED: Pagamento online disponível apenas para pedidos confirmados (status atual: %).', v_order.status;
  END IF;

  IF v_order.payment_status IN ('paid', 'partially_refunded', 'refunded', 'disputed') THEN
    RAISE EXCEPTION 'ORDER_ALREADY_PAID: Este pedido já possui pagamento confirmado.';
  END IF;

  IF v_order.delivery_mode = 'delivery' AND v_order.shipping_fee_cents IS NULL THEN
    RAISE EXCEPTION 'UNDETERMINED_SHIPPING: O valor de entrega deste pedido ainda está a combinar. Defina o valor do frete antes de liberar o pagamento online.';
  END IF;

  v_expected_total := v_order.subtotal_cents + COALESCE(v_order.shipping_fee_cents, 0) - COALESCE(v_order.discount_cents, 0);
  IF v_expected_total <= 0 OR v_order.total_cents <> v_expected_total THEN
    RAISE EXCEPTION 'INVALID_ORDER_TOTAL: O total do pedido (%) diverge da soma validada (%).', v_order.total_cents, v_expected_total;
  END IF;

  IF v_order.currency <> 'BRL' THEN
    RAISE EXCEPTION 'UNSUPPORTED_CURRENCY: Moeda % não suportada para checkout.', v_order.currency;
  END IF;

  -- Resolução estrita da conexão ativa do MESMO provedor (zero fallback cross-provider)
  SELECT *
    INTO v_conn
    FROM public.retail_payment_connections
   WHERE tenant_id = p_tenant_id
     AND store_id = v_order.store_id
     AND provider = p_provider
     AND seller_account_id = p_seller_account_id
     AND status = 'connected'
     AND environment = 'sandbox'
     AND archived_at IS NULL
   LIMIT 1
   FOR SHARE;

  IF NOT FOUND THEN
    SELECT *
      INTO v_conn
      FROM public.retail_payment_connections
     WHERE tenant_id = p_tenant_id
       AND store_id = v_order.store_id
       AND provider = p_provider
       AND status = 'connected'
       AND environment = 'sandbox'
       AND archived_at IS NULL
     LIMIT 1
     FOR SHARE;
  END IF;

  IF NOT FOUND OR COALESCE(NULLIF(trim(v_conn.seller_account_id), ''), '') = '' THEN
    RAISE EXCEPTION 'GATEWAY_NOT_CONNECTED: Estabelecimento não possui conta de pagamento conectada em modo Sandbox.';
  END IF;

  IF v_conn.provider <> p_provider THEN
    RAISE EXCEPTION 'PROVIDER_MISMATCH: Provedor (%) diverge da conexão selecionada (%).',
      p_provider, v_conn.provider;
  END IF;

  IF v_conn.seller_account_id <> p_seller_account_id THEN
    RAISE EXCEPTION 'SELLER_ACCOUNT_MISMATCH: Conta recebedora (%) diverge da conta conectada ao estabelecimento (%).',
      p_seller_account_id, v_conn.seller_account_id;
  END IF;

  SELECT *
    INTO v_payment
    FROM public.retail_payments
   WHERE tenant_id = p_tenant_id
     AND idempotency_key = p_idempotency_key
   LIMIT 1;

  IF FOUND THEN
    SELECT *
      INTO v_attempt
      FROM public.retail_payment_attempts
     WHERE payment_id = v_payment.id
     ORDER BY attempt_number DESC
     LIMIT 1;

    RETURN jsonb_build_object(
      'deduplicated', true,
      'payment', to_jsonb(v_payment),
      'attempt', to_jsonb(v_attempt)
    );
  END IF;

  SELECT *
    INTO v_payment
    FROM public.retail_payments
   WHERE tenant_id = p_tenant_id
     AND order_id = v_order.id
     AND status IN ('pending', 'failed', 'expired')
     AND amount_cents = v_order.total_cents
     AND connection_id = v_conn.id
     AND seller_account_id = v_conn.seller_account_id
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.retail_payments (
      tenant_id, store_id, order_id, connection_id, provider, environment,
      external_preference_id, external_reference, seller_account_id,
      currency, amount_cents, status, payment_method, payment_method_label,
      checkout_url, idempotency_key, payer_email_masked, metadata
    ) VALUES (
      p_tenant_id, v_order.store_id, v_order.id, v_conn.id, p_provider, 'sandbox',
      p_external_preference_id, p_external_reference, v_conn.seller_account_id,
      v_order.currency, v_order.total_cents, 'pending', 'hosted_checkout', 'Checkout Pro',
      p_checkout_url, p_idempotency_key, p_payer_email_masked, COALESCE(p_metadata, '{}'::jsonb)
    )
    RETURNING * INTO v_payment;
  ELSE
    UPDATE public.retail_payment_attempts
       SET status = 'expired',
           failure_reason = 'Nova sessão de checkout solicitada',
           updated_at = now()
     WHERE payment_id = v_payment.id
       AND status = 'pending';

    UPDATE public.retail_payments
       SET external_preference_id = p_external_preference_id,
           external_reference = p_external_reference,
           checkout_url = p_checkout_url,
           status = 'pending',
           failed_at = NULL,
           expired_at = NULL,
           metadata = COALESCE(v_payment.metadata, '{}'::jsonb) || COALESCE(p_metadata, '{}'::jsonb),
           updated_at = now()
     WHERE id = v_payment.id
    RETURNING * INTO v_payment;
  END IF;

  SELECT COALESCE(MAX(attempt_number), 0) + 1
    INTO v_next_attempt_num
    FROM public.retail_payment_attempts
   WHERE payment_id = v_payment.id;

  INSERT INTO public.retail_payment_attempts (
    tenant_id, store_id, order_id, payment_id, attempt_number, provider,
    external_attempt_id, amount_cents, currency, status, payment_method,
    checkout_url, idempotency_key, expires_at, metadata
  ) VALUES (
    p_tenant_id, v_order.store_id, v_order.id, v_payment.id, v_next_attempt_num, p_provider,
    p_external_preference_id, v_order.total_cents, v_order.currency, 'pending', 'hosted_checkout',
    p_checkout_url, p_idempotency_key || ':attempt:' || v_next_attempt_num, p_expires_at, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING * INTO v_attempt;

  UPDATE public.retail_orders
     SET payment_status = 'pending',
         updated_at = now()
   WHERE id = v_order.id;

  INSERT INTO public.retail_payment_events (
    tenant_id, store_id, order_id, payment_id, provider,
    external_event_id, event_type, signature_verified, processing_status,
    previous_status, new_status, amount_cents, currency, payload_summary
  ) VALUES (
    p_tenant_id, v_order.store_id, v_order.id, v_payment.id, p_provider,
    'session:' || v_attempt.id::text, 'payment.session_created', true, 'processed',
    v_order.payment_status, 'pending', v_order.total_cents, v_order.currency,
    jsonb_build_object('attemptNumber', v_next_attempt_num, 'externalPreferenceId', p_external_preference_id, 'connectionId', v_conn.id)
  )
  ON CONFLICT (provider, external_event_id) DO NOTHING;

  RETURN jsonb_build_object(
    'deduplicated', false,
    'payment', to_jsonb(v_payment),
    'attempt', to_jsonb(v_attempt)
  );
END;
$$;

-- 11. Privilégios explícitos e revogação estrita (§18)
REVOKE ALL ON TABLE public.retail_payment_routing_configs FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.retail_payment_routing_configs FROM authenticated;

REVOKE ALL ON FUNCTION public.list_retail_payment_connections_summary(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_retail_payment_routing_config(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_retail_payment_routing_config(UUID, UUID, UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, INTEGER, TEXT, INTEGER, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.deactivate_retail_payment_connection_tx(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.list_retail_payment_connections_summary(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_retail_payment_routing_config(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.upsert_retail_payment_routing_config(UUID, UUID, UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, INTEGER, TEXT, INTEGER, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.deactivate_retail_payment_connection_tx(UUID, UUID, TEXT, UUID) TO service_role;
