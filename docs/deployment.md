# DevEssent Platform — Procedimentos de Implantação

## 1. Princípios Operacionais de Deploy
- **Ambiente Imutável:** O bundle gerado para produção não contém scripts de seed nem fixtures de desenvolvimento.
- **Fail-Closed:** A aplicação não sobe caso as variáveis de ambiente obrigatórias não passem no schema de validação (`src/lib/environment/env.ts`).
- **Segurança de Segredos:** A chave `SUPABASE_SERVICE_ROLE_KEY` é estritamente confidencial e nunca deve ser configurada em variáveis com prefixo `NEXT_PUBLIC_`.

## 2. Checklist Pré-Deploy
- [ ] `pnpm check:project` executado com sucesso (zero violações de import de sandbox-data).
- [ ] `DEVESSENT_ENV_FILE=.env.staging.local pnpm check:env` validado com configurações do destino autorizado.
- [ ] `pnpm typecheck` aprovado sem qualquer erro.
- [ ] `pnpm exec eslint src/` aprovado sem erros nem avisos.
- [ ] `pnpm exec vitest run tests/unit/` e testes de contrato/integração aprovados.
- [ ] `pnpm build:staging` e `pnpm cf:build:staging` + `pnpm cf:verify:staging` aprovados sem `mysql2`/segredos.
- [ ] Migrations SQL validadas primeiro em projeto Cloud QA isolado e aplicadas no Supabase Cloud alvo seguindo a ordem controlada (Stage 1 `000016` antes do Worker `02.2`; Stage 2 `000017` somente após homologação intermediária).
- [ ] Consulte o runbook completo em [docs/operations/DEPLOYMENT_AND_ROLLBACK.md](./operations/DEPLOYMENT_AND_ROLLBACK.md).

