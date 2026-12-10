-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar antes de lançar notas em "Contas a pagar".
--
-- Contas a pagar visíveis ao cliente: notas de fornecedor lançadas pela equipe, com condição
-- (à vista/parcelado) e forma de pagamento (boleto/Pix/cartão). Cada parcela é uma DESPESA em
-- "LancamentoFinanceiro", ligada pela tabela "ParcelaNotaFornecedor".
-- Não altera nem apaga dados: só cria tipos e tabelas novas ("LancamentoFinanceiro" não muda).
-- Até ser aplicada, o restante do sistema funciona normalmente; a tela Contas a pagar mostra o aviso.
--
-- Rollback: prisma/rollbacks/20261211000000_notas_fornecedor.down.sql

-- CreateEnum
CREATE TYPE "CondicaoPagamento" AS ENUM ('A_VISTA', 'PARCELADO');

-- CreateEnum
CREATE TYPE "FormaPagamento" AS ENUM ('BOLETO', 'PIX', 'CARTAO');

-- CreateTable
CREATE TABLE "NotaFornecedor" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "fornecedor" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "valorTotal" DECIMAL(14,2) NOT NULL,
    "condicao" "CondicaoPagamento" NOT NULL,
    "formaPagamento" "FormaPagamento" NOT NULL,
    "situacao" "SituacaoNotaFiscal" NOT NULL DEFAULT 'ATIVA',
    "observacao" TEXT,
    "criadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotaFornecedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotaFornecedor_valorTotal_check" CHECK ("valorTotal" > 0)
);

-- CreateTable
CREATE TABLE "ParcelaNotaFornecedor" (
    "id" TEXT NOT NULL,
    "notaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "lancamentoId" TEXT NOT NULL,

    CONSTRAINT "ParcelaNotaFornecedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ParcelaNotaFornecedor_numero_check" CHECK ("numero" >= 1)
);

-- CreateIndex
CREATE INDEX "NotaFornecedor_empresaId_criadoEm_idx" ON "NotaFornecedor"("empresaId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelaNotaFornecedor_lancamentoId_key" ON "ParcelaNotaFornecedor"("lancamentoId");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelaNotaFornecedor_notaId_numero_key" ON "ParcelaNotaFornecedor"("notaId", "numero");

-- AddForeignKey
ALTER TABLE "NotaFornecedor" ADD CONSTRAINT "NotaFornecedor_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFornecedor" ADD CONSTRAINT "NotaFornecedor_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaNotaFornecedor" ADD CONSTRAINT "ParcelaNotaFornecedor_notaId_fkey" FOREIGN KEY ("notaId") REFERENCES "NotaFornecedor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaNotaFornecedor" ADD CONSTRAINT "ParcelaNotaFornecedor_lancamentoId_fkey" FOREIGN KEY ("lancamentoId") REFERENCES "LancamentoFinanceiro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabelas novas já nascem protegidas: RLS ligado (o app conecta como dono, que ignora RLS)
-- e sem privilégios para os papéis da API pública do Supabase, quando existirem.
ALTER TABLE "NotaFornecedor" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "NotaFornecedor" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "NotaFornecedor" FROM authenticated;
  END IF;
END $$;

ALTER TABLE "ParcelaNotaFornecedor" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ParcelaNotaFornecedor" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ParcelaNotaFornecedor" FROM authenticated;
  END IF;
END $$;
