-- PREPARADA, NAO APLICADA. Aplicar somente com autorizacao (de preferencia apos o backup B1).
-- Depende de 20261124000000_lancamento_financeiro e 20261124010000_etapas_e_status.
--
-- Cria contas bancarias, centros de custo, categorias proprias, importacoes de extrato,
-- movimentacoes bancarias, conciliacoes e notas fiscais, e acrescenta colunas opcionais
-- (competencia, conta, centro de custo, nota fiscal, origem) a LancamentoFinanceiro.
-- Nao altera nem apaga dados existentes: todas as colunas novas de LancamentoFinanceiro sao opcionais.

-- CreateEnum
CREATE TYPE "StatusMovimentacao" AS ENUM ('PENDENTE', 'CONCILIADA', 'IGNORADA');

-- CreateEnum
CREATE TYPE "TipoConciliacao" AS ENUM ('AUTOMATICA', 'MANUAL');

-- CreateEnum
CREATE TYPE "TipoNotaFiscal" AS ENUM ('ENTRADA', 'SAIDA');

-- CreateEnum
CREATE TYPE "SituacaoNotaFiscal" AS ENUM ('ATIVA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoArquivoNota" AS ENUM ('XML', 'PDF');

-- AlterTable
ALTER TABLE "LancamentoFinanceiro" ADD COLUMN     "centroCustoId" TEXT,
ADD COLUMN     "competencia" DATE,
ADD COLUMN     "contaBancariaId" TEXT,
ADD COLUMN     "notaFiscalId" TEXT,
ADD COLUMN     "origem" TEXT;

-- CreateTable
CREATE TABLE "ContaBancaria" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "banco" TEXT NOT NULL,
    "agencia" TEXT,
    "numero" TEXT,
    "saldoInicial" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "dataSaldoInicial" DATE,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContaBancaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentroCusto" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentroCusto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoriaFinanceira" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoLancamento" NOT NULL,
    "nome" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoriaFinanceira_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacaoExtrato" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "contaBancariaId" TEXT NOT NULL,
    "arquivoNome" TEXT NOT NULL,
    "arquivoHash" TEXT NOT NULL,
    "formato" TEXT NOT NULL,
    "periodoInicio" DATE NOT NULL,
    "periodoFim" DATE NOT NULL,
    "totalLinhas" INTEGER NOT NULL,
    "importadas" INTEGER NOT NULL,
    "duplicadas" INTEGER NOT NULL,
    "ignoradas" INTEGER NOT NULL,
    "usuarioId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportacaoExtrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MovimentacaoBancaria" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "contaBancariaId" TEXT NOT NULL,
    "importacaoId" TEXT NOT NULL,
    "linhaArquivo" INTEGER NOT NULL,
    "data" DATE NOT NULL,
    "descricao" TEXT NOT NULL,
    "documento" TEXT,
    "valor" DECIMAL(14,2) NOT NULL,
    "chave" TEXT NOT NULL,
    "status" "StatusMovimentacao" NOT NULL DEFAULT 'PENDENTE',
    "motivoIgnorada" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovimentacaoBancaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conciliacao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "movimentacaoId" TEXT NOT NULL,
    "lancamentoId" TEXT NOT NULL,
    "tipo" "TipoConciliacao" NOT NULL,
    "criterio" TEXT NOT NULL,
    "diferencaValor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "diferencaDias" INTEGER NOT NULL DEFAULT 0,
    "usuarioId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeitaEm" TIMESTAMP(3),
    "desfeitaPorId" TEXT,
    "motivoDesfeita" TEXT,

    CONSTRAINT "Conciliacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotaFiscal" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoNotaFiscal" NOT NULL,
    "modelo" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "serie" TEXT NOT NULL DEFAULT '',
    "chaveAcesso" TEXT,
    "cnpjEmitente" TEXT NOT NULL,
    "cnpjDestinatario" TEXT NOT NULL,
    "nomeParte" TEXT NOT NULL,
    "emissao" DATE NOT NULL,
    "vencimento" DATE,
    "valorTotal" DECIMAL(14,2) NOT NULL,
    "situacao" "SituacaoNotaFiscal" NOT NULL DEFAULT 'ATIVA',
    "observacao" TEXT,
    "criadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotaFiscal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotaFiscalArquivo" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "notaFiscalId" TEXT NOT NULL,
    "tipo" "TipoArquivoNota" NOT NULL,
    "nome" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "enviadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotaFiscalArquivo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContaBancaria_empresaId_nome_key" ON "ContaBancaria"("empresaId", "nome");

-- CreateIndex
CREATE UNIQUE INDEX "CentroCusto_empresaId_nome_key" ON "CentroCusto"("empresaId", "nome");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaFinanceira_empresaId_tipo_nome_key" ON "CategoriaFinanceira"("empresaId", "tipo", "nome");

-- CreateIndex
CREATE INDEX "ImportacaoExtrato_contaBancariaId_criadoEm_idx" ON "ImportacaoExtrato"("contaBancariaId", "criadoEm");

-- CreateIndex
CREATE INDEX "MovimentacaoBancaria_empresaId_data_idx" ON "MovimentacaoBancaria"("empresaId", "data");

-- CreateIndex
CREATE UNIQUE INDEX "MovimentacaoBancaria_contaBancariaId_chave_key" ON "MovimentacaoBancaria"("contaBancariaId", "chave");

-- CreateIndex
CREATE INDEX "Conciliacao_movimentacaoId_idx" ON "Conciliacao"("movimentacaoId");

-- CreateIndex
CREATE INDEX "Conciliacao_lancamentoId_idx" ON "Conciliacao"("lancamentoId");

-- CreateIndex
CREATE INDEX "NotaFiscal_empresaId_emissao_idx" ON "NotaFiscal"("empresaId", "emissao");

-- CreateIndex
CREATE INDEX "NotaFiscal_empresaId_cnpjEmitente_numero_idx" ON "NotaFiscal"("empresaId", "cnpjEmitente", "numero");

-- CreateIndex
CREATE INDEX "NotaFiscalArquivo_notaFiscalId_idx" ON "NotaFiscalArquivo"("notaFiscalId");

-- CreateIndex
CREATE INDEX "LancamentoFinanceiro_contaBancariaId_idx" ON "LancamentoFinanceiro"("contaBancariaId");

-- CreateIndex
CREATE INDEX "LancamentoFinanceiro_notaFiscalId_idx" ON "LancamentoFinanceiro"("notaFiscalId");

-- AddForeignKey
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_centroCustoId_fkey" FOREIGN KEY ("centroCustoId") REFERENCES "CentroCusto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_notaFiscalId_fkey" FOREIGN KEY ("notaFiscalId") REFERENCES "NotaFiscal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaBancaria" ADD CONSTRAINT "ContaBancaria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentroCusto" ADD CONSTRAINT "CentroCusto_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoriaFinanceira" ADD CONSTRAINT "CategoriaFinanceira_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoExtrato" ADD CONSTRAINT "ImportacaoExtrato_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoExtrato" ADD CONSTRAINT "ImportacaoExtrato_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoExtrato" ADD CONSTRAINT "ImportacaoExtrato_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimentacaoBancaria" ADD CONSTRAINT "MovimentacaoBancaria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimentacaoBancaria" ADD CONSTRAINT "MovimentacaoBancaria_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimentacaoBancaria" ADD CONSTRAINT "MovimentacaoBancaria_importacaoId_fkey" FOREIGN KEY ("importacaoId") REFERENCES "ImportacaoExtrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conciliacao" ADD CONSTRAINT "Conciliacao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conciliacao" ADD CONSTRAINT "Conciliacao_movimentacaoId_fkey" FOREIGN KEY ("movimentacaoId") REFERENCES "MovimentacaoBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conciliacao" ADD CONSTRAINT "Conciliacao_lancamentoId_fkey" FOREIGN KEY ("lancamentoId") REFERENCES "LancamentoFinanceiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conciliacao" ADD CONSTRAINT "Conciliacao_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conciliacao" ADD CONSTRAINT "Conciliacao_desfeitaPorId_fkey" FOREIGN KEY ("desfeitaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFiscal" ADD CONSTRAINT "NotaFiscal_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFiscal" ADD CONSTRAINT "NotaFiscal_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFiscalArquivo" ADD CONSTRAINT "NotaFiscalArquivo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFiscalArquivo" ADD CONSTRAINT "NotaFiscalArquivo_notaFiscalId_fkey" FOREIGN KEY ("notaFiscalId") REFERENCES "NotaFiscal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaFiscalArquivo" ADD CONSTRAINT "NotaFiscalArquivo_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Regras que o Prisma nao expressa no schema
-- Uma conciliacao ATIVA por movimentacao e por lancamento (as desfeitas ficam no historico).
CREATE UNIQUE INDEX "Conciliacao_movimentacao_ativa_unica" ON "Conciliacao"("movimentacaoId") WHERE "desfeitaEm" IS NULL;
CREATE UNIQUE INDEX "Conciliacao_lancamento_ativa_unica" ON "Conciliacao"("lancamentoId") WHERE "desfeitaEm" IS NULL;

-- Notas: chave de acesso unica por empresa; e uma unica nota ativa com o mesmo emitente/modelo/serie/numero.
CREATE UNIQUE INDEX "NotaFiscal_chave_unica" ON "NotaFiscal"("empresaId", "chaveAcesso") WHERE "chaveAcesso" IS NOT NULL;
CREATE UNIQUE INDEX "NotaFiscal_numero_ativa_unica" ON "NotaFiscal"("empresaId", "tipo", "cnpjEmitente", "modelo", "serie", "numero") WHERE "situacao" = 'ATIVA';

ALTER TABLE "NotaFiscal"
  ADD CONSTRAINT "NotaFiscal_valor_check" CHECK ("valorTotal" > 0),
  ADD CONSTRAINT "NotaFiscal_chave_check" CHECK ("chaveAcesso" IS NULL OR "chaveAcesso" ~ '^[0-9]{44}$');
ALTER TABLE "MovimentacaoBancaria" ADD CONSTRAINT "MovimentacaoBancaria_valor_check" CHECK ("valor" <> 0);
ALTER TABLE "LancamentoFinanceiro" ADD CONSTRAINT "LancamentoFinanceiro_origem_check" CHECK ("origem" IS NULL OR "origem" IN ('MANUAL', 'NOTA_FISCAL', 'EXTRATO'));

-- Tabelas novas ja nascem protegidas: RLS ligado (o app conecta como dono, que ignora RLS)
-- e sem privilegios para os papeis da API publica do Supabase, quando existirem.
ALTER TABLE "ContaBancaria" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CentroCusto" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CategoriaFinanceira" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImportacaoExtrato" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MovimentacaoBancaria" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Conciliacao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotaFiscal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotaFiscalArquivo" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ContaBancaria" FROM anon;
    REVOKE ALL ON TABLE "CentroCusto" FROM anon;
    REVOKE ALL ON TABLE "CategoriaFinanceira" FROM anon;
    REVOKE ALL ON TABLE "ImportacaoExtrato" FROM anon;
    REVOKE ALL ON TABLE "MovimentacaoBancaria" FROM anon;
    REVOKE ALL ON TABLE "Conciliacao" FROM anon;
    REVOKE ALL ON TABLE "NotaFiscal" FROM anon;
    REVOKE ALL ON TABLE "NotaFiscalArquivo" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ContaBancaria" FROM authenticated;
    REVOKE ALL ON TABLE "CentroCusto" FROM authenticated;
    REVOKE ALL ON TABLE "CategoriaFinanceira" FROM authenticated;
    REVOKE ALL ON TABLE "ImportacaoExtrato" FROM authenticated;
    REVOKE ALL ON TABLE "MovimentacaoBancaria" FROM authenticated;
    REVOKE ALL ON TABLE "Conciliacao" FROM authenticated;
    REVOKE ALL ON TABLE "NotaFiscal" FROM authenticated;
    REVOKE ALL ON TABLE "NotaFiscalArquivo" FROM authenticated;
  END IF;
END $$;
