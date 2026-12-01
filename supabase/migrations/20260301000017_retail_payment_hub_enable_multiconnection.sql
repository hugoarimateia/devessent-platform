-- ==============================================================================
-- DEVESSENT PLATFORM — PHASE 02.2: PAYMENT HUB CORE (STAGE 2: CONTRACT / ENABLE)
-- ATENÇÃO — ORDEM OBRIGATÓRIA DE EXECUÇÃO:
--   Aplicar ESTA migration SOMENTE APÓS:
--     1. A Stage 1 (20260301000016_retail_payment_hub_core.sql) ter sido aplicada;
--     2. O Worker da Phase 02.2 já estar publicado substituindo o Worker e734b5d.
-- ==============================================================================
-- Remove as restrições legadas de unicidade única por tenant/store e habilita
-- múltiplas conexões por loja (uma conexão ativa por slot store_id+provider+environment).
-- ==============================================================================

ALTER TABLE public.retail_payment_connections
  DROP CONSTRAINT IF EXISTS retail_payment_connections_tenant_id_key,
  DROP CONSTRAINT IF EXISTS retail_payment_connections_store_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_retail_payment_connections_active_slot
  ON public.retail_payment_connections (store_id, provider, environment)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_retail_payment_connections_tenant_status
  ON public.retail_payment_connections (tenant_id, status, created_at DESC);
