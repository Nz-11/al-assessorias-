# Estado das migrations: banco de desenvolvimento × histórico do Prisma

> Documento de diagnóstico. **Nenhum comando deste arquivo foi executado** ao escrevê-lo
> (2026-12-09): sem conexão ao banco, sem `migrate resolve`, sem `migrate deploy`.
> As informações sobre o banco vêm dos diagnósticos somente-leitura de 2026-11-25 e 2026-11-26.
> Antes de agir, **refaça a conferência** da seção 4: o banco pode ter mudado desde então.

## 1. Resumo

| Migration | Conteúdo | No banco (diag. 2026-11-26) | Em `_prisma_migrations` |
|---|---|---|---|
| `20261119000000_init` | tabelas, enums e FKs iniciais | aplicada | **registrada** |
| `20261123000000_parametro_salario_familia` | tabela de parâmetros anuais | aplicada | **registrada** |
| `20261124000000_lancamento_financeiro` | enums `TipoLancamento`/`StatusLancamento`, tabela `LancamentoFinanceiro` (+ CHECKs, RLS, REVOKE) | **aplicada por completo** | ❌ sem registro |
| `20261124010000_etapas_e_status` | `ADD VALUE IF NOT EXISTS`: `EtapaAdmissao.CANCELADA`, `EtapaRescisao.CANCELADA`, `StatusSolicitacao.REJEITADA` | **não aplicada** | ❌ sem registro |
| `20261124020000_financeiro_conciliacao_notas` | 5 enums, 8 tabelas (contas, extratos, conciliação, notas), colunas opcionais em `LancamentoFinanceiro` | **aplicada por completo** | ❌ sem registro |
| `20261125000000_auditoria_arquivos` | `ADD VALUE IF NOT EXISTS`: `AcaoAuditoria.DOWNLOAD`, `ACESSO_NEGADO` | **aplicada** (entre 25 e 26/11, por alguém, fora do Prisma) | ❌ sem registro |
| `20261209000000_dependente_historico_restrict` | FKs de `Dependente` e `HistoricoColaborador` → `ON DELETE RESTRICT` | não aplicada (preparada) | ❌ |

As **três migrations aplicadas sem registro** são `20261124000000`, `20261124020000` e `20261125000000`.
A única realmente pendente entre as antigas é `20261124010000`.

## 2. Evidências

- **Banco (diagnósticos somente-leitura, 25 e 26/11):** `_prisma_migrations` tinha só `init` e
  `parametro_salario_familia`. Tabelas, colunas, FKs, CHECKs, índices parciais, RLS e enums das
  três migrations estavam presentes. `prisma migrate diff` (banco → schema) mostrava apenas os três
  `ADD VALUE` de `20261124010000`.
- **Schema:** `prisma/schema.prisma` não mudou entre o commit `7a651d7` (26/11, 11h06) e o diagnóstico
  (26/11, à tarde), até a alteração de RESTRICT desta etapa.
- **Arquivos locais (verificado em 2026-12-09, offline):** aplicadas em sequência num PostgreSQL 17.5
  em memória (PGlite), as 7 migrations produzem exatamente o `schema.prisma` atual
  (`prisma migrate diff` → *empty migration*). Ou seja, os arquivos são coerentes com o schema.
- **Origem provável:** os três arquivos têm no cabeçalho "PREPARADA, NÃO APLICADA", mas estão no
  banco. Foram executados fora do Prisma (provavelmente pelo SQL Editor do Supabase). Como não
  passaram por `migrate deploy`, nenhuma linha foi gravada em `_prisma_migrations`.
- **Dependências:** `20261124020000` declara depender de `20261124000000` e `20261124010000`. Na
  prática só usa `LancamentoFinanceiro` (da `000000`); não usa nenhum valor de enum da `010000`. Por
  isso ela pôde ser aplicada sem a `010000`.
- **Git:** os arquivos das quatro migrations de 24 e 25/11 entraram no repositório só no commit
  `7a651d7` (26/11), **depois** de três delas já estarem no banco. Não há como provar, sem consultar
  o banco, que o texto executado é idêntico ao do arquivo. A coerência estrutural (diff vazio em 26/11)
  é a evidência disponível.

## 3. Consequências

- `prisma migrate deploy` hoje começaria por `20261124000000` e **falharia** no primeiro
  `CREATE TYPE "TipoLancamento"` (tipo já existe; erro P3018). A migration ficaria registrada como
  falha, os `deploy` seguintes parariam com P3009 e **nenhuma** posterior seria aplicada, inclusive
  `20261209000000`.
- `prisma migrate status` acusa 5 migrations "não aplicadas", embora três estejam no banco.
- **Não editar** os arquivos dessas migrations, nem os comentários desatualizados do cabeçalho: o
  Prisma guarda o checksum do arquivo ao registrar. Editar agora geraria divergência de checksum
  depois.

## 4. Procedimento proposto (NÃO executado; exige autorização)

1. Backup do banco de desenvolvimento.
2. Conferência **somente leitura** (transação `READ ONLY`, depois `ROLLBACK`):

   ```sql
   -- histórico
   SELECT migration_name, finished_at, rolled_back_at, applied_steps_count
     FROM _prisma_migrations ORDER BY started_at;
   -- 20261124000000
   SELECT to_regtype('"TipoLancamento"'), to_regtype('"StatusLancamento"'), to_regclass('"LancamentoFinanceiro"');
   -- 20261124010000 (espera-se ausência de CANCELADA/REJEITADA)
   SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname IN ('EtapaAdmissao','EtapaRescisao','StatusSolicitacao') ORDER BY 1, e.enumsortorder;
   -- 20261124020000
   SELECT to_regclass('"ContaBancaria"'), to_regclass('"CentroCusto"'), to_regclass('"CategoriaFinanceira"'),
          to_regclass('"ImportacaoExtrato"'), to_regclass('"MovimentacaoBancaria"'), to_regclass('"Conciliacao"'),
          to_regclass('"NotaFiscal"'), to_regclass('"NotaFiscalArquivo"');
   SELECT column_name FROM information_schema.columns
    WHERE table_name = 'LancamentoFinanceiro' AND column_name IN ('competencia','contaBancariaId','centroCustoId','notaFiscalId','origem');
   -- 20261125000000
   SELECT e.enumlabel FROM pg_enum e WHERE e.enumtypid = to_regtype('"AcaoAuditoria"');
   -- 20261209000000 (antes: 'c' = CASCADE; depois: 'r' = RESTRICT)
   SELECT conname, confdeltype, confupdtype FROM pg_constraint
    WHERE conname IN ('Dependente_colaboradorId_fkey', 'HistoricoColaborador_colaboradorId_fkey');
   ```

   E, com a URL direta do banco de desenvolvimento: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`.
   Antes de aplicar, o resultado esperado são só os três `ADD VALUE` da `010000` e a troca das duas FKs.

3. Só se a conferência confirmar o quadro da seção 1:
   ```
   npx prisma migrate resolve --applied 20261124000000_lancamento_financeiro
   npx prisma migrate resolve --applied 20261124020000_financeiro_conciliacao_notas
   npx prisma migrate resolve --applied 20261125000000_auditoria_arquivos
   npx prisma migrate status   # deve listar como pendentes só 20261124010000 e 20261209000000
   ```
4. `npm run db:migrate` (`prisma migrate deploy`): aplica `20261124010000` (só `ADD VALUE IF NOT EXISTS`,
   segura mesmo se algum valor já existir) e `20261209000000`.
5. Repetir as consultas do passo 2 e o `migrate diff` (esperado: vazio).

Se a conferência do passo 2 mostrar **qualquer** diferença (objeto faltando, coluna a mais, enum
diferente), **não** usar `resolve --applied` para aquela migration: investigar antes.

## 5. Rollback de `20261209000000`

Arquivo: `prisma/rollbacks/20261209000000_dependente_historico_restrict.down.sql` (fora de
`prisma/migrations`, para o Prisma não o executar). O caminho preferido é transformar o conteúdo
numa **nova** migration "para frente". O uso manual exige voltar o `schema.prisma` para
`onDelete: Cascade` (detalhes no próprio arquivo).
