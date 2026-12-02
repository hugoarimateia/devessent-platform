# ADR 004: Arquitetura Oficial Docker-Free (Windows + Supabase Cloud + XAMPP Opcional + Cloudflare Workers)

## Contexto
Durante a evolução do projeto (`docs/RELATORIO_PERFORMANCE_LOCAL.md`, Fases `6D.1` e `02.2.1`), constatou-se que executar toda a stack local do Supabase via Docker Desktop + WSL2 em estações Windows de `8 GB` de RAM consome memória significativa (`vmmemWSL` ~`3,0–3,3 GB` commitados) e pressiona o disco do sistema `C:\`. Além disso, a plataforma consolidou fluxos oficiais diretamente contra o **Supabase Cloud** (PostgreSQL 17 gerenciado, Auth, PostgREST, Storage e RLS reais), mantendo **XAMPP / MariaDB** como opção leve offline para desenvolvimento de interface e testes compatíveis.

O Docker Desktop foi removido intencionalmente da estação de desenvolvimento.

## Decisão Permanente
Fica estabelecida a **Docker-Free Development Architecture** como padrão oficial da DevEssent Platform:
1. **Desenvolvimento local no Windows sem containers:** Node.js + pnpm + Next.js App Router, sem exigir Docker Desktop, Podman, Rancher Desktop ou distribuições WSL.
2. **Camada oficial de persistência, Auth e RLS:** **Supabase Cloud** (`auebnppzxcvtaaqqlbts` em Staging; projeto dedicado futuro em Produção), operado via `pnpm dev:staging`, `pnpm build:staging` e `supabase@3.1.0`.
3. **Camada local offline opcional (XAMPP / MariaDB):** mantida exclusivamente para testes cotidianos de UI, formulários, catálogo e fluxos suportados pelos adaptadores em `local-test/xampp/` via `pnpm dev:xampp`. **Regra estrita:** o XAMPP **não** substitui PostgreSQL, RLS, Supabase Auth ou RPCs financeiras PostgreSQL.
4. **Validação real de migrations PostgreSQL sem Docker:**
   - **Estratégia A (Preferencial):** projeto Supabase Cloud descartável dedicado (`devessent-platform-migration-qa`) no **slot gratuito disponível** (`$0/mês`) da organização `DevEssent` (`wctzfhlxtmmbvlalmuxe`), protegido pelo guard fail-closed [`scripts/lib/migration-qa-env.ts`](../../scripts/lib/migration-qa-env.ts) (bloqueia explicitamente Staging `auebnppzxcvtaaqqlbts`) via `.env.migration-qa.local`.
   - **Estratégia B (Supabase Branching):** indisponível no plano Free atual (exige plano pago Pro).
   - **Estratégia C (Rollout controlado em Staging oficial):** quando não houver projeto QA dedicado ativo, utiliza preflight read-only, verificação Expand-and-Contract e gates sequenciais (`000016` -> Worker -> estabilização -> `000017` somente mediante autorização). Testes destrutivos de rollback/restore não são executados contra Staging.
5. **Matriz Empírica da Supabase CLI `v3.1.0` sem Docker:**
   - **Funcionam 100% sem Docker:** `orgs list`, `projects list`, `projects create`, `branches list`, `migration list --remote`, `db push --dry-run --remote`, `db push --remote`, `db query --remote --read-only`, `gen types typescript --remote` (`pnpm db:types`), `backups list`, `db advisors --remote`.
   - **Exigem Docker local (não usar como pré-requisito local):** `supabase start`, `supabase db reset --local`, `supabase db diff`, `supabase db dump` (sem `--dry-run`). Para dump lógico sem Docker, utilizar cliente nativo PostgreSQL (`pg_dump`) autorizado fora do Git, nunca armazenando dumps no repositório.

## Consequências
- **Positivas:** zero sobrecarga de VM/WSL na máquina do desenvolvedor; paridade real de PostgreSQL 17, PostgREST, GoTrue e RLS no Supabase Cloud; manutenção explícita de fronteiras de segurança (`migration-qa-env.ts` e `staging-env.ts`).
- **Restrições e Cuidados:** nunca usar `supabase db push` cegamente em Staging quando duas etapas Expand-and-Contract (`000016` e `000017`) estiverem simultaneamente na pasta `supabase/migrations/`; usar `--workdir` isolado ou revisão prévia estrita (`--dry-run`). Documentos históricos anteriores (`docs/RELATORIO_FASE_*`, `sandbox-data/README.md`) permanecem preservados como registro histórico, porém instruções que exigiam Docker localmente passam a ser obsoletas pelo presente ADR.
