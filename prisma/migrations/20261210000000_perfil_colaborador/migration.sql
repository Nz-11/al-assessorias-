-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar antes de cadastrar usuários com o perfil Colaborador.
--
-- Perfil COLABORADOR: o funcionário entra no sistema e vê só os próprios dados.
--  • acrescenta o valor COLABORADOR ao enum "Perfil";
--  • cria "UsuarioColaborador", que liga o usuário ao próprio cadastro (um para um).
-- Não altera nem apaga dados. Até ser aplicada, o restante do sistema funciona normalmente;
-- apenas o cadastro de usuários Colaborador responde que aguarda esta migration.
--
-- Rollback: prisma/rollbacks/20261210000000_perfil_colaborador.down.sql

-- AlterEnum
ALTER TYPE "Perfil" ADD VALUE IF NOT EXISTS 'COLABORADOR';

-- CreateTable
CREATE TABLE "UsuarioColaborador" (
    "usuarioId" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsuarioColaborador_pkey" PRIMARY KEY ("usuarioId")
);

-- CreateIndex
CREATE UNIQUE INDEX "UsuarioColaborador_colaboradorId_key" ON "UsuarioColaborador"("colaboradorId");

-- AddForeignKey
ALTER TABLE "UsuarioColaborador" ADD CONSTRAINT "UsuarioColaborador_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsuarioColaborador" ADD CONSTRAINT "UsuarioColaborador_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabela nova já nasce protegida: RLS ligado (o app conecta como dono, que ignora RLS)
-- e sem privilégios para os papéis da API pública do Supabase, quando existirem.
ALTER TABLE "UsuarioColaborador" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "UsuarioColaborador" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "UsuarioColaborador" FROM authenticated;
  END IF;
END $$;
