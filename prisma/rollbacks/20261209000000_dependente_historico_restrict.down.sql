-- ROLLBACK MANUAL de 20261209000000_dependente_historico_restrict: restaura ON DELETE CASCADE.
-- Fica FORA de prisma/migrations de propósito: o Prisma não o executa nem o confunde com migration.
--
-- Não executar sem autorização. Caminhos:
--  • Preferido (o Prisma Migrate é só "para frente"): criar uma NOVA migration com este conteúdo
--    (sem BEGIN/COMMIT) e aplicá-la normalmente. O histórico fica coerente.
--  • Emergência: executar este arquivo manualmente. O registro de 20261209000000 continua
--    "aplicado" em _prisma_migrations, e o schema.prisma precisa voltar a onDelete: Cascade nas
--    duas relações; caso contrário o próximo `migrate dev` acusa divergência.
--
-- Atenção: depois do rollback, um DELETE de colaborador volta a apagar dependentes e histórico.
--
-- Conferência (somente leitura), antes e depois: confdeltype 'r' = RESTRICT, 'c' = CASCADE.
--   SELECT conname, confdeltype, confupdtype FROM pg_constraint
--    WHERE conname IN ('Dependente_colaboradorId_fkey', 'HistoricoColaborador_colaboradorId_fkey');

BEGIN;

ALTER TABLE "Dependente"
  DROP CONSTRAINT "Dependente_colaboradorId_fkey",
  ADD CONSTRAINT "Dependente_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "HistoricoColaborador"
  DROP CONSTRAINT "HistoricoColaborador_colaboradorId_fkey",
  ADD CONSTRAINT "HistoricoColaborador_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
