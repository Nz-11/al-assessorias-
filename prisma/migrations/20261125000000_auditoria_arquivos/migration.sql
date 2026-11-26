-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar somente com autorização:
--    npm run db:migrate
--
-- Somente acrescenta valores ao enum de auditoria. Não altera nem apaga dados.
-- Até ser aplicada, downloads e acessos negados a arquivos continuam sendo auditados,
-- mas gravados com acao = 'STATUS' e depois.operacao = 'DOWNLOAD' | 'ACESSO_NEGADO'.

ALTER TYPE "AcaoAuditoria" ADD VALUE IF NOT EXISTS 'DOWNLOAD';
ALTER TYPE "AcaoAuditoria" ADD VALUE IF NOT EXISTS 'ACESSO_NEGADO';
