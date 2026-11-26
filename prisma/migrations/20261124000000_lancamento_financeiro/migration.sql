-- Financeiro: lançamentos de receitas e despesas por empresa.
-- PREPARADA, NÃO APLICADA. Aplicar só com autorização (npm run db:migrate), depois do backup B1.
-- CreateEnum
CREATE TYPE "TipoLancamento" AS ENUM ('RECEITA', 'DESPESA');

-- CreateEnum
CREATE TYPE "StatusLancamento" AS ENUM ('PENDENTE', 'PAGO', 'CANCELADO');

-- CreateTable
CREATE TABLE "LancamentoFinanceiro" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoLancamento" NOT NULL,
    "descricao" TEXT NOT NULL,
    "categoria" TEXT NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL,
    "vencimento" DATE NOT NULL,
    "pagamento" DATE,
    "status" "StatusLancamento" NOT NULL DEFAULT 'PENDENTE',
    "observacao" TEXT,
    "criadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LancamentoFinanceiro_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LancamentoFinanceiro_empresaId_vencimento_idx" ON "LancamentoFinanceiro"("empresaId", "vencimento");

-- CreateIndex
CREATE INDEX "LancamentoFinanceiro_empresaId_status_idx" ON "LancamentoFinanceiro"("empresaId", "status");

-- AddForeignKey
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Regras que o Prisma não expressa no schema
ALTER TABLE "LancamentoFinanceiro"
  ADD CONSTRAINT "LancamentoFinanceiro_valor_check" CHECK ("valor" > 0),
  ADD CONSTRAINT "LancamentoFinanceiro_pagamento_check" CHECK (("status" = 'PAGO') = ("pagamento" IS NOT NULL));

-- Tabela nova já nasce protegida: RLS ligado (o app conecta como dono, que ignora RLS)
-- e sem privilégios para os papéis da API pública do Supabase, quando existirem.
ALTER TABLE "LancamentoFinanceiro" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "LancamentoFinanceiro" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "LancamentoFinanceiro" FROM authenticated;
  END IF;
END $$;
