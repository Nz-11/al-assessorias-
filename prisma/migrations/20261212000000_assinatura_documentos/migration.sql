-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar antes de pedir assinaturas de documentos.
--
-- Assinatura de documentos por aceite no app (assinatura eletrônica simples): cada linha é um
-- signatário de um documento, com status, data, IP, navegador e o SHA-256 do arquivo.
-- Não altera nem apaga dados: só cria um tipo e uma tabela nova ("Documento" não muda).
-- Até ser aplicada, o restante do sistema funciona normalmente; a tela Assinaturas mostra o aviso.
--
-- Rollback: prisma/rollbacks/20261212000000_assinatura_documentos.down.sql

-- CreateEnum
CREATE TYPE "StatusAssinatura" AS ENUM ('PENDENTE', 'ASSINADO', 'RECUSADO', 'CANCELADO');

-- CreateTable
CREATE TABLE "AssinaturaDocumento" (
    "id" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "signatarioId" TEXT NOT NULL,
    "status" "StatusAssinatura" NOT NULL DEFAULT 'PENDENTE',
    "mensagem" TEXT,
    "prazo" DATE,
    "hashSolicitado" TEXT NOT NULL,
    "solicitadoPorId" TEXT,
    "solicitadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondidoEm" TIMESTAMP(3),
    "hashAssinado" TEXT,
    "ip" TEXT,
    "navegador" TEXT,
    "motivoRecusa" TEXT,

    CONSTRAINT "AssinaturaDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssinaturaDocumento_signatarioId_status_idx" ON "AssinaturaDocumento"("signatarioId", "status");

-- CreateIndex
CREATE INDEX "AssinaturaDocumento_documentoId_idx" ON "AssinaturaDocumento"("documentoId");

-- Um único pedido pendente por documento e signatário.
CREATE UNIQUE INDEX "AssinaturaDocumento_pendente_unico" ON "AssinaturaDocumento"("documentoId", "signatarioId") WHERE "status" = 'PENDENTE';

-- AddForeignKey
ALTER TABLE "AssinaturaDocumento" ADD CONSTRAINT "AssinaturaDocumento_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "Documento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssinaturaDocumento" ADD CONSTRAINT "AssinaturaDocumento_signatarioId_fkey" FOREIGN KEY ("signatarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssinaturaDocumento" ADD CONSTRAINT "AssinaturaDocumento_solicitadoPorId_fkey" FOREIGN KEY ("solicitadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tabela nova já nasce protegida: RLS ligado (o app conecta como dono, que ignora RLS)
-- e sem privilégios para os papéis da API pública do Supabase, quando existirem.
ALTER TABLE "AssinaturaDocumento" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "AssinaturaDocumento" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "AssinaturaDocumento" FROM authenticated;
  END IF;
END $$;
