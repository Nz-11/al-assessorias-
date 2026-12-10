-- ROLLBACK MANUAL de 20261211000000_notas_fornecedor. Fica FORA de prisma/migrations de propósito.
-- Não executar sem autorização.
--
-- Remove as notas de fornecedor e o vínculo com as parcelas. As DESPESAS geradas em
-- "LancamentoFinanceiro" CONTINUAM no Financeiro interno (só perdem a ligação com a nota).

BEGIN;

DROP TABLE IF EXISTS "ParcelaNotaFornecedor";
DROP TABLE IF EXISTS "NotaFornecedor";
DROP TYPE IF EXISTS "FormaPagamento";
DROP TYPE IF EXISTS "CondicaoPagamento";

COMMIT;
