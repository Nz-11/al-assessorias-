-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar somente com autorização, depois de reconciliar o histórico
--    de migrations (ver prisma/ESTADO-MIGRATIONS.md) e de um backup.
--
-- Dependente e HistoricoColaborador deixam de ser apagados em cascata junto com o Colaborador:
-- ON DELETE CASCADE → ON DELETE RESTRICT (ON UPDATE CASCADE é mantido).
-- Um DELETE de colaborador que ainda tenha dependentes ou histórico passa a falhar (erro 23503 /
-- Prisma P2003) em vez de apagá-los silenciosamente. A exclusão do aplicativo já remove esses
-- registros explicitamente antes do colaborador (lib/colaborador-operacoes.ts).
--
-- Não altera nem apaga dados. Os nomes das constraints são os criados em 20261119000000_init
-- (nenhuma migration posterior os altera). DROP e ADD ficam na MESMA instrução por tabela, então
-- cada troca é atômica por si: a FK nunca fica ausente, mesmo se o script não rodar numa transação.
-- O ADD valida as linhas existentes (todas já satisfazem a FK) com bloqueio breve das tabelas.
--
-- Rollback: prisma/rollbacks/20261209000000_dependente_historico_restrict.down.sql

-- AlterForeignKey
ALTER TABLE "Dependente"
  DROP CONSTRAINT "Dependente_colaboradorId_fkey",
  ADD CONSTRAINT "Dependente_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterForeignKey
ALTER TABLE "HistoricoColaborador"
  DROP CONSTRAINT "HistoricoColaborador_colaboradorId_fkey",
  ADD CONSTRAINT "HistoricoColaborador_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
