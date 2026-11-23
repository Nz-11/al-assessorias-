-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Perfil" AS ENUM ('ADMIN', 'ANALISTA', 'CLIENTE');

-- CreateEnum
CREATE TYPE "RegimeTributario" AS ENUM ('SIMPLES', 'PRESUMIDO', 'REAL');

-- CreateEnum
CREATE TYPE "StatusFolha" AS ENUM ('ABERTA', 'EM_CONFERENCIA', 'ENVIADA_CLIENTE', 'FECHADA');

-- CreateEnum
CREATE TYPE "SituacaoColaborador" AS ENUM ('ATIVO', 'EXPERIENCIA', 'FERIAS', 'AFASTADO', 'DESLIGADO');

-- CreateEnum
CREATE TYPE "Parentesco" AS ENUM ('CONJUGE', 'COMPANHEIRO', 'FILHO', 'ENTEADO', 'PAI_MAE', 'MENOR_TUTELADO', 'OUTRO');

-- CreateEnum
CREATE TYPE "EtapaAdmissao" AS ENUM ('DOCUMENTACAO', 'EXAME_ADMISSIONAL', 'CONTRATO_ESOCIAL', 'CONCLUIDA');

-- CreateEnum
CREATE TYPE "StatusFerias" AS ENUM ('PROGRAMADA', 'AVISADA', 'PAGA', 'EM_GOZO', 'CONCLUIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoAfastamento" AS ENUM ('INSS', 'LICENCA_MATERNIDADE', 'ATESTADO', 'ACIDENTE_TRABALHO');

-- CreateEnum
CREATE TYPE "TipoRescisao" AS ENUM ('SEM_JUSTA_CAUSA', 'PEDIDO_DEMISSAO', 'ACORDO_484A', 'TERMINO_EXPERIENCIA', 'JUSTA_CAUSA');

-- CreateEnum
CREATE TYPE "AvisoPrevio" AS ENUM ('TRABALHADO', 'INDENIZADO', 'NAO_SE_APLICA');

-- CreateEnum
CREATE TYPE "EtapaRescisao" AS ENUM ('AVISO_EM_CURSO', 'EM_CALCULO', 'CALCULO_CONFERIDO', 'AGUARDANDO_PAGAMENTO', 'HOMOLOGADA');

-- CreateEnum
CREATE TYPE "TipoDocumento" AS ENUM ('ASO', 'CONTRATO', 'RG_CPF', 'COMPROVANTE_RESIDENCIA', 'CTPS', 'FICHA_REGISTRO', 'CERTIDAO', 'ATESTADO', 'RECIBO_FERIAS', 'TRCT', 'OUTRO');

-- CreateEnum
CREATE TYPE "TipoAlerta" AS ENUM ('FERIAS_VENCENDO', 'FERIAS_VENCIDA', 'AVISO_FERIAS', 'PAGAMENTO_FERIAS', 'EXPERIENCIA_1', 'EXPERIENCIA_2', 'ASO_VENCENDO', 'ASO_RETORNO', 'RETORNO_AFASTAMENTO', 'PAGAMENTO_RESCISAO', 'DOCUMENTO_VENCENDO', 'OBRIGACAO');

-- CreateEnum
CREATE TYPE "StatusAlerta" AS ENUM ('PENDENTE', 'CONCLUIDO', 'IGNORADO');

-- CreateEnum
CREATE TYPE "TipoObrigacao" AS ENUM ('FGTS_DIGITAL', 'DCTFWEB_DARF', 'ESOCIAL_PERIODICOS', 'SALARIO_5_DIA_UTIL', 'DECIMO_TERCEIRO_1', 'DECIMO_TERCEIRO_2', 'PERSONALIZADA');

-- CreateEnum
CREATE TYPE "RegraVencimento" AS ENUM ('DIA_FIXO', 'DIA_UTIL', 'DATA_ANUAL');

-- CreateEnum
CREATE TYPE "AjusteFimDeSemana" AS ENUM ('ANTECIPAR', 'POSTERGAR', 'NENHUM');

-- CreateEnum
CREATE TYPE "StatusSolicitacao" AS ENUM ('NOVA', 'EM_ANDAMENTO', 'AGUARDANDO_CLIENTE', 'CONCLUIDA');

-- CreateEnum
CREATE TYPE "Prioridade" AS ENUM ('BAIXA', 'MEDIA', 'ALTA', 'URGENTE');

-- CreateEnum
CREATE TYPE "AcaoAuditoria" AS ENUM ('CRIAR', 'ATUALIZAR', 'EXCLUIR', 'STATUS', 'LOGIN');

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senhaHash" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsuarioEmpresa" (
    "usuarioId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsuarioEmpresa_pkey" PRIMARY KEY ("usuarioId","empresaId")
);

-- CreateTable
CREATE TABLE "Empresa" (
    "id" TEXT NOT NULL,
    "razaoSocial" TEXT NOT NULL,
    "nomeFantasia" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "regime" "RegimeTributario" NOT NULL,
    "cidade" TEXT NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "jornadaPadrao" TEXT NOT NULL,
    "jornadaSemanalMin" INTEGER NOT NULL DEFAULT 2640,
    "sindicato" TEXT,
    "corAba" TEXT NOT NULL DEFAULT '#0f766e',
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "analistaResponsavelId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Empresa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FolhaCompetencia" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "competencia" DATE NOT NULL,
    "status" "StatusFolha" NOT NULL DEFAULT 'ABERTA',
    "totalBruto" DECIMAL(14,2),
    "observacao" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FolhaCompetencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Colaborador" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "matricula" TEXT,
    "nome" TEXT NOT NULL,
    "cpf" TEXT NOT NULL,
    "rg" TEXT,
    "dataNascimento" DATE,
    "sexo" TEXT,
    "email" TEXT,
    "telefone" TEXT,
    "endereco" TEXT,
    "pis" TEXT,
    "cargo" TEXT NOT NULL,
    "cbo" TEXT,
    "departamento" TEXT,
    "salario" DECIMAL(12,2) NOT NULL,
    "dataAdmissao" DATE NOT NULL,
    "jornada" TEXT NOT NULL,
    "jornadaSemanalMin" INTEGER NOT NULL DEFAULT 2640,
    "situacao" "SituacaoColaborador" NOT NULL DEFAULT 'ATIVO',
    "diasExperiencia1" INTEGER NOT NULL DEFAULT 45,
    "diasExperiencia2" INTEGER NOT NULL DEFAULT 45,
    "dataDesligamento" DATE,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Colaborador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dependente" (
    "id" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cpf" TEXT,
    "dataNascimento" DATE NOT NULL,
    "parentesco" "Parentesco" NOT NULL,
    "deduzIrrf" BOOLEAN NOT NULL DEFAULT false,
    "salarioFamilia" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dependente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricoColaborador" (
    "id" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "usuarioId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HistoricoColaborador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Admissao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cpf" TEXT NOT NULL,
    "cargo" TEXT NOT NULL,
    "salario" DECIMAL(12,2) NOT NULL,
    "dataPrevista" DATE NOT NULL,
    "jornada" TEXT NOT NULL,
    "etapa" "EtapaAdmissao" NOT NULL DEFAULT 'DOCUMENTACAO',
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "colaboradorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Admissao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdmissaoChecklistItem" (
    "id" TEXT NOT NULL,
    "admissaoId" TEXT NOT NULL,
    "etapa" "EtapaAdmissao" NOT NULL,
    "descricao" TEXT NOT NULL,
    "feito" BOOLEAN NOT NULL DEFAULT false,
    "feitoPorId" TEXT,
    "feitoEm" TIMESTAMP(3),

    CONSTRAINT "AdmissaoChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodoAquisitivo" (
    "id" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "limiteConcessivo" DATE NOT NULL,
    "diasDireito" INTEGER NOT NULL DEFAULT 30,

    CONSTRAINT "PeriodoAquisitivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ferias" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "periodoAquisitivoId" TEXT NOT NULL,
    "inicio" DATE NOT NULL,
    "dias" INTEGER NOT NULL,
    "abonoPecuniario" BOOLEAN NOT NULL DEFAULT false,
    "diasAbono" INTEGER NOT NULL DEFAULT 0,
    "dataLimiteAviso" DATE NOT NULL,
    "dataLimitePagamento" DATE NOT NULL,
    "emDobro" BOOLEAN NOT NULL DEFAULT false,
    "status" "StatusFerias" NOT NULL DEFAULT 'PROGRAMADA',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ferias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Afastamento" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "tipo" "TipoAfastamento" NOT NULL,
    "inicio" DATE NOT NULL,
    "retornoPrevisto" DATE,
    "retornoEfetivo" DATE,
    "cid" TEXT,
    "numeroCat" TEXT,
    "exigeAsoRetorno" BOOLEAN NOT NULL DEFAULT false,
    "observacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Afastamento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rescisao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "tipo" "TipoRescisao" NOT NULL,
    "avisoPrevio" "AvisoPrevio" NOT NULL,
    "dataAviso" DATE,
    "diasAviso" INTEGER,
    "ultimoDia" DATE NOT NULL,
    "prazoPagamento" DATE NOT NULL,
    "etapa" "EtapaRescisao" NOT NULL DEFAULT 'AVISO_EM_CURSO',
    "valorEstimado" DECIMAL(12,2),
    "memoriaCalculo" JSONB,
    "pagoEm" DATE,
    "observacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rescisao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodoApuracao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "fechado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PeriodoApuracao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApuracaoPonto" (
    "id" TEXT NOT NULL,
    "periodoId" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "horasExtras50Min" INTEGER NOT NULL DEFAULT 0,
    "horasExtras100Min" INTEGER NOT NULL DEFAULT 0,
    "bancoMovimentoMin" INTEGER NOT NULL DEFAULT 0,
    "bancoSaldoMin" INTEGER NOT NULL DEFAULT 0,
    "faltasDias" INTEGER NOT NULL DEFAULT 0,
    "atrasosMin" INTEGER NOT NULL DEFAULT 0,
    "origem" TEXT NOT NULL DEFAULT 'MANUAL',

    CONSTRAINT "ApuracaoPonto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Documento" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "colaboradorId" TEXT,
    "solicitacaoId" TEXT,
    "tipo" "TipoDocumento" NOT NULL,
    "nome" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "validade" DATE,
    "assinaturaPendente" BOOLEAN NOT NULL DEFAULT false,
    "enviadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObrigacaoConfig" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoObrigacao" NOT NULL,
    "descricao" TEXT NOT NULL,
    "regra" "RegraVencimento" NOT NULL,
    "dia" INTEGER NOT NULL,
    "mes" INTEGER,
    "ajuste" "AjusteFimDeSemana" NOT NULL DEFAULT 'ANTECIPAR',
    "sabadoDiaUtil" BOOLEAN NOT NULL DEFAULT true,
    "ativa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ObrigacaoConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feriado" (
    "id" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "nome" TEXT NOT NULL,
    "uf" TEXT,

    CONSTRAINT "Feriado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alerta" (
    "id" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "colaboradorId" TEXT,
    "tipo" "TipoAlerta" NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT,
    "vencimento" DATE NOT NULL,
    "status" "StatusAlerta" NOT NULL DEFAULT 'PENDENTE',
    "referenciaTipo" TEXT,
    "referenciaId" TEXT,
    "concluidoPorId" TEXT,
    "concluidoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Alerta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Solicitacao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "prioridade" "Prioridade" NOT NULL DEFAULT 'MEDIA',
    "status" "StatusSolicitacao" NOT NULL DEFAULT 'NOVA',
    "solicitanteId" TEXT NOT NULL,
    "responsavelId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Solicitacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolicitacaoComentario" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "autorId" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "interno" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolicitacaoComentario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT,
    "empresaId" TEXT,
    "entidade" TEXT NOT NULL,
    "entidadeId" TEXT NOT NULL,
    "acao" "AcaoAuditoria" NOT NULL,
    "antes" JSONB,
    "depois" JSONB,
    "ip" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_email_key" ON "Usuario"("email");

-- CreateIndex
CREATE INDEX "UsuarioEmpresa_empresaId_idx" ON "UsuarioEmpresa"("empresaId");

-- CreateIndex
CREATE UNIQUE INDEX "Empresa_cnpj_key" ON "Empresa"("cnpj");

-- CreateIndex
CREATE UNIQUE INDEX "FolhaCompetencia_empresaId_competencia_key" ON "FolhaCompetencia"("empresaId", "competencia");

-- CreateIndex
CREATE INDEX "Colaborador_empresaId_situacao_idx" ON "Colaborador"("empresaId", "situacao");

-- CreateIndex
CREATE INDEX "Colaborador_cpf_idx" ON "Colaborador"("cpf");

-- CreateIndex
CREATE INDEX "Dependente_colaboradorId_idx" ON "Dependente"("colaboradorId");

-- CreateIndex
CREATE INDEX "HistoricoColaborador_colaboradorId_data_idx" ON "HistoricoColaborador"("colaboradorId", "data");

-- CreateIndex
CREATE UNIQUE INDEX "Admissao_colaboradorId_key" ON "Admissao"("colaboradorId");

-- CreateIndex
CREATE INDEX "Admissao_empresaId_etapa_idx" ON "Admissao"("empresaId", "etapa");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodoAquisitivo_colaboradorId_inicio_key" ON "PeriodoAquisitivo"("colaboradorId", "inicio");

-- CreateIndex
CREATE INDEX "Ferias_empresaId_inicio_idx" ON "Ferias"("empresaId", "inicio");

-- CreateIndex
CREATE INDEX "Afastamento_empresaId_inicio_idx" ON "Afastamento"("empresaId", "inicio");

-- CreateIndex
CREATE INDEX "Rescisao_empresaId_etapa_idx" ON "Rescisao"("empresaId", "etapa");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodoApuracao_empresaId_inicio_key" ON "PeriodoApuracao"("empresaId", "inicio");

-- CreateIndex
CREATE UNIQUE INDEX "ApuracaoPonto_periodoId_colaboradorId_key" ON "ApuracaoPonto"("periodoId", "colaboradorId");

-- CreateIndex
CREATE INDEX "Documento_empresaId_validade_idx" ON "Documento"("empresaId", "validade");

-- CreateIndex
CREATE INDEX "Documento_colaboradorId_idx" ON "Documento"("colaboradorId");

-- CreateIndex
CREATE INDEX "ObrigacaoConfig_empresaId_idx" ON "ObrigacaoConfig"("empresaId");

-- CreateIndex
CREATE UNIQUE INDEX "Feriado_data_uf_key" ON "Feriado"("data", "uf");

-- CreateIndex
CREATE UNIQUE INDEX "Alerta_chave_key" ON "Alerta"("chave");

-- CreateIndex
CREATE INDEX "Alerta_empresaId_status_vencimento_idx" ON "Alerta"("empresaId", "status", "vencimento");

-- CreateIndex
CREATE INDEX "Solicitacao_empresaId_status_idx" ON "Solicitacao"("empresaId", "status");

-- CreateIndex
CREATE INDEX "AuditLog_entidade_entidadeId_idx" ON "AuditLog"("entidade", "entidadeId");

-- CreateIndex
CREATE INDEX "AuditLog_empresaId_criadoEm_idx" ON "AuditLog"("empresaId", "criadoEm");

-- AddForeignKey
ALTER TABLE "UsuarioEmpresa" ADD CONSTRAINT "UsuarioEmpresa_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsuarioEmpresa" ADD CONSTRAINT "UsuarioEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Empresa" ADD CONSTRAINT "Empresa_analistaResponsavelId_fkey" FOREIGN KEY ("analistaResponsavelId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolhaCompetencia" ADD CONSTRAINT "FolhaCompetencia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Colaborador" ADD CONSTRAINT "Colaborador_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dependente" ADD CONSTRAINT "Dependente_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoricoColaborador" ADD CONSTRAINT "HistoricoColaborador_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Admissao" ADD CONSTRAINT "Admissao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Admissao" ADD CONSTRAINT "Admissao_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdmissaoChecklistItem" ADD CONSTRAINT "AdmissaoChecklistItem_admissaoId_fkey" FOREIGN KEY ("admissaoId") REFERENCES "Admissao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdmissaoChecklistItem" ADD CONSTRAINT "AdmissaoChecklistItem_feitoPorId_fkey" FOREIGN KEY ("feitoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodoAquisitivo" ADD CONSTRAINT "PeriodoAquisitivo_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ferias" ADD CONSTRAINT "Ferias_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ferias" ADD CONSTRAINT "Ferias_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ferias" ADD CONSTRAINT "Ferias_periodoAquisitivoId_fkey" FOREIGN KEY ("periodoAquisitivoId") REFERENCES "PeriodoAquisitivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Afastamento" ADD CONSTRAINT "Afastamento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Afastamento" ADD CONSTRAINT "Afastamento_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rescisao" ADD CONSTRAINT "Rescisao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rescisao" ADD CONSTRAINT "Rescisao_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodoApuracao" ADD CONSTRAINT "PeriodoApuracao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoPonto" ADD CONSTRAINT "ApuracaoPonto_periodoId_fkey" FOREIGN KEY ("periodoId") REFERENCES "PeriodoApuracao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoPonto" ADD CONSTRAINT "ApuracaoPonto_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObrigacaoConfig" ADD CONSTRAINT "ObrigacaoConfig_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_concluidoPorId_fkey" FOREIGN KEY ("concluidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_solicitanteId_fkey" FOREIGN KEY ("solicitanteId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoComentario" ADD CONSTRAINT "SolicitacaoComentario_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoComentario" ADD CONSTRAINT "SolicitacaoComentario_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───────────── Regras adicionais (fora do alcance do schema Prisma) ─────────────

-- Readmissão permitida, mas no máximo UM vínculo não desligado por CPF na mesma empresa.
CREATE UNIQUE INDEX "Colaborador_vinculo_ativo_unico"
  ON "Colaborador" ("empresaId", "cpf")
  WHERE "situacao" <> 'DESLIGADO';

-- Contrato de experiência: dois períodos positivos (prorrogação opcional = 0), soma ≤ 90 dias.
ALTER TABLE "Colaborador"
  ADD CONSTRAINT "Colaborador_experiencia_check"
  CHECK ("diasExperiencia1" > 0 AND "diasExperiencia2" >= 0 AND "diasExperiencia1" + "diasExperiencia2" <= 90);

-- Dependente: não pode haver o mesmo CPF duas vezes para o mesmo colaborador.
CREATE UNIQUE INDEX "Dependente_colaborador_cpf_unico"
  ON "Dependente" ("colaboradorId", "cpf")
  WHERE "cpf" IS NOT NULL;
