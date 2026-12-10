-- ROLLBACK MANUAL de 20261212000000_assinatura_documentos. Fica FORA de prisma/migrations de propósito.
-- Não executar sem autorização: APAGA os registros de assinatura (quem assinou, quando, IP, hash).
-- Antes, exporte a tabela se precisar guardar a prova das assinaturas:
--   SELECT * FROM "AssinaturaDocumento";

BEGIN;

DROP TABLE IF EXISTS "AssinaturaDocumento";
DROP TYPE IF EXISTS "StatusAssinatura";

COMMIT;
