# DevEssent Platform — Guia de Desenvolvimento (Arquitetura Docker-Free)

> **Decisão Permanente ([ADR 004](./decisions/004-docker-free-architecture.md)):** A DevEssent Platform adota o modelo **Docker-Free Workstation + Ephemeral Supabase CI QA**: a estação Windows do proprietário opera nativamente **sem Docker Desktop e sem WSL2** (usando **Supabase Cloud** como backend oficial, **XAMPP/MariaDB** opcional offline e binários portáteis cliente PostgreSQL 17 em `D:\DevEssent-Tools\postgresql-17\bin` para backup lógico), enquanto a validação descartável de migrations PostgreSQL roda em runners Linux gratuitos do GitHub Actions (`payment-hub-migration-qa.yml`).

## 1. Requisitos do Ambiente
- Windows 10/11 nativo
- Node.js >= 20 (recomendado 22+ ou 24+)
- pnpm >= 9 (recomendado 10/12+)
- Git
- `.env.staging.local` (para Supabase Cloud Staging) e/ou XAMPP MariaDB local opcional (`.env.local`)

## 2. Fluxos Oficiais de Desenvolvimento (`package.json`)

```powershell
# 1. Instalar dependências
pnpm install

# 2. Validar arquitetura e variáveis do ambiente alvo
pnpm check:project
$env:DEVESSENT_ENV_FILE=".env.staging.local"; pnpm check:env

# 3. Desenvolvimento diário contra Supabase Cloud Staging (sem Docker)
pnpm dev:staging

# 4. Desenvolvimento offline opcional com XAMPP / MariaDB (UI e fluxos compatíveis)
pnpm xampp:migrate
pnpm xampp:seed
pnpm dev:xampp
```

## 3. Comandos Padronizados Verificados

- `pnpm dev:staging` / `pnpm build:staging` / `pnpm start:staging`: Executa ou compila a aplicação apontando estritamente para o Supabase Cloud Staging autorizado (`auebnppzxcvtaaqqlbts`).
- `pnpm cf:build:staging` / `pnpm cf:verify:staging` / `pnpm cf:deploy:staging`: Compila, audita bundle (`< 64 MiB`, zero `mysql2`/XAMPP) e publica no Cloudflare Workers Staging.
- `pnpm dev:xampp`: Inicia modo local secundário offline com MariaDB (`127.0.0.1:3306`) para UI e catálogo sem tocar na nuvem. **Proibido** em builds de produção.
- `pnpm typecheck` / `pnpm exec eslint src/`: Validação estrita TypeScript e ESLint.
- `pnpm exec vitest run tests/unit/`: Suíte unitária e de contratos offline.
- `pnpm check:project`: Garante integridade arquitetural e isolamento de `sandbox-data/`.
- `pnpm db:types`: Gera `src/types/database.types.ts` via `supabase gen types typescript --remote` (sem Docker).

