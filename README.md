# AL Assessorias · Departamento Pessoal

Web app multiempresa de gestão de DP. Next.js 16 (App Router, Cache Components) · TypeScript · Tailwind 4 + shadcn/ui · Prisma 7 + PostgreSQL (Supabase) · Auth.js v5.

## Setup local

```bash
npm install                 # também roda `prisma generate`
cp .env.example .env.local  # preencha as variáveis (ver abaixo)
npm run db:migrate          # aplica as migrations no Supabase (usa DIRECT_URL)
npm run db:seed             # feriados + administrador inicial, se não houver nenhum (idempotente)
npm run dev                 # http://localhost:3000
```

Variáveis obrigatórias no `.env.local`: `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET` (gere com `npx auth secret`), `SEED_ADMIN_NOME`, `SEED_ADMIN_EMAIL` e `SEED_ADMIN_PASSWORD` (só usadas pelo seed quando o banco ainda não tem administrador).
Nas URLs do Supabase, troque `[YOUR-PASSWORD]` pela senha real do banco (caracteres especiais precisam de URL-encoding, ex.: `@` → `%40`).
`SUPABASE_SERVICE_ROLE_KEY` é usada apenas no servidor — nunca a exponha com prefixo `NEXT_PUBLIC_`.

## Scripts

| Script | O que faz |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` / `lint` | TypeScript / ESLint |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:migrate:dev` | cria nova migration a partir do schema |
| `npm run db:seed` | feriados e admin inicial; não cria dados de exemplo (pode rodar de novo sem duplicar) |
| `npm run db:studio` | Prisma Studio |

## Estrutura

```
prisma/                 schema, migrations (inclui índice parcial de vínculo ativo), seed
src/proxy.ts            proteção de rotas (otimista) + sincroniza ?empresa= com cookie
src/auth.ts             Auth.js (credenciais, bcrypt, auditoria de login)
src/lib/sessao.ts       usuário atual (revalidado no banco a cada requisição)
src/lib/escopo.ts       empresas permitidas + empresa selecionada → filtro de toda query
src/lib/acao.ts         wrapper de Server Actions: sessão → perfil → Zod
src/lib/auditoria.ts    log de auditoria (campos sensíveis mascarados)
src/app/(dashboard)/    módulos (um diretório por item do menu)
```

## Parâmetros anuais

Valores definidos por portaria (ex.: salário-família) ficam no banco, por ano, e são mantidos pelo administrador em **Parâmetros legais** (`/parametros`). Atualize todo janeiro; sem o ano corrente cadastrado, o sistema não aceita marcar dependentes para salário-família.
