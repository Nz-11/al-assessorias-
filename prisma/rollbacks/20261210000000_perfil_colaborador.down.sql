-- ROLLBACK MANUAL de 20261210000000_perfil_colaborador. Fica FORA de prisma/migrations de propósito.
-- Não executar sem autorização.
--
-- Remove a tabela de vínculo (os logins de colaborador perdem o acesso). O valor COLABORADOR do enum
-- "Perfil" NÃO é removido: o PostgreSQL não remove valores de enum. Antes, troque o perfil (ou
-- desative) os usuários Colaborador:
--   SELECT id, nome, email FROM "Usuario" WHERE perfil = 'COLABORADOR';

BEGIN;

DROP TABLE IF EXISTS "UsuarioColaborador";

COMMIT;
