// Rótulos e tons de enums exibidos na interface (sem dependências de servidor).
import type { Parentesco, RegimeTributario, SituacaoColaborador, StatusFolha } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";

export const SITUACOES = ["ATIVO", "EXPERIENCIA", "FERIAS", "AFASTADO", "DESLIGADO"] as const;

export const ROTULO_SITUACAO: Record<SituacaoColaborador, string> = {
  ATIVO: "Ativo",
  EXPERIENCIA: "Em experiência",
  FERIAS: "Em férias",
  AFASTADO: "Afastado",
  DESLIGADO: "Desligado",
};

export const TOM_SITUACAO: Record<SituacaoColaborador, Tom> = {
  ATIVO: "ok",
  EXPERIENCIA: "info",
  FERIAS: "info",
  AFASTADO: "atencao",
  DESLIGADO: "neutro",
};

export const REGIMES = ["SIMPLES", "PRESUMIDO", "REAL"] as const;

export const ROTULO_REGIME: Record<RegimeTributario, string> = {
  SIMPLES: "Simples Nacional",
  PRESUMIDO: "Lucro Presumido",
  REAL: "Lucro Real",
};

export const PARENTESCOS = ["CONJUGE", "COMPANHEIRO", "FILHO", "ENTEADO", "PAI_MAE", "MENOR_TUTELADO", "OUTRO"] as const;

export const ROTULO_PARENTESCO: Record<Parentesco, string> = {
  CONJUGE: "Cônjuge",
  COMPANHEIRO: "Companheiro(a)",
  FILHO: "Filho(a)",
  ENTEADO: "Enteado(a)",
  PAI_MAE: "Pai / mãe",
  MENOR_TUTELADO: "Menor sob tutela",
  OUTRO: "Outro",
};

export const STATUS_FOLHA = ["ABERTA", "EM_CONFERENCIA", "ENVIADA_CLIENTE", "FECHADA"] as const;

export const ROTULO_FOLHA: Record<StatusFolha, string> = {
  ABERTA: "Aberta",
  EM_CONFERENCIA: "Em conferência",
  ENVIADA_CLIENTE: "Enviada ao cliente",
  FECHADA: "Fechada",
};

export const TOM_FOLHA: Record<StatusFolha, Tom> = {
  ABERTA: "neutro",
  EM_CONFERENCIA: "atencao",
  ENVIADA_CLIENTE: "info",
  FECHADA: "ok",
};

export const ROTULO_HISTORICO: Record<string, string> = {
  ADMISSAO: "Admissão",
  ALTERACAO_SALARIAL: "Alteração salarial",
  ALTERACAO_CARGO: "Mudança de cargo",
  ALTERACAO_JORNADA: "Alteração de jornada",
  ALTERACAO_SITUACAO: "Situação",
  AFASTAMENTO: "Afastamento",
  DESLIGAMENTO: "Desligamento",
  CADASTRO: "Cadastro",
  FERIAS: "Férias",
  RESCISAO: "Rescisão",
  JORNADA: "Jornada",
  TRANSFERENCIA_EMPRESA: "Troca de empresa (correção)",
};

/** Paleta de cores das abas (contraste ok sobre fundo claro e escuro). */
export const CORES_ABA = ["#d97706", "#0f766e", "#2563eb", "#7c3aed", "#16a34a", "#db2777", "#dc2626", "#0891b2", "#4d7c0f", "#9333ea"];

export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;
