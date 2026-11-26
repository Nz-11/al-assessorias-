// Regras e rótulos de Solicitações (sem dependências de servidor).
import type { Prioridade, StatusSolicitacao } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";

export const TIPOS_SOLICITACAO = [
  "Admissão",
  "Férias",
  "Afastamento",
  "Desligamento",
  "Alteração cadastral",
  "Folha de pagamento",
  "Documentos",
  "Outros",
] as const;

export const PRIORIDADES = ["BAIXA", "MEDIA", "ALTA", "URGENTE"] as const;

export const ROTULO_PRIORIDADE: Record<Prioridade, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", URGENTE: "Urgente" };
export const TOM_PRIORIDADE: Record<Prioridade, Tom> = { BAIXA: "neutro", MEDIA: "info", ALTA: "atencao", URGENTE: "critico" };
/** Prazo de atendimento sugerido (dias corridos desde a abertura). */
export const PRAZO_DIAS_PRIORIDADE: Record<Prioridade, number> = { URGENTE: 1, ALTA: 2, MEDIA: 5, BAIXA: 10 };

/** Status em aberto (lista segura para filtros antes da migration de status). */
export const STATUS_SOLICITACAO_ABERTOS = ["NOVA", "EM_ANDAMENTO", "AGUARDANDO_CLIENTE"] as const;

export const ROTULO_STATUS_SOLICITACAO: Record<StatusSolicitacao, string> = {
  NOVA: "Nova",
  EM_ANDAMENTO: "Em andamento",
  AGUARDANDO_CLIENTE: "Aguardando cliente",
  CONCLUIDA: "Concluída",
  REJEITADA: "Rejeitada",
};

export const TOM_STATUS_SOLICITACAO: Record<StatusSolicitacao, Tom> = {
  NOVA: "atencao",
  EM_ANDAMENTO: "info",
  AGUARDANDO_CLIENTE: "neutro",
  CONCLUIDA: "ok",
  REJEITADA: "critico",
};

/** Transições que a equipe pode fazer a partir de cada status. */
export const TRANSICOES_EQUIPE: Record<StatusSolicitacao, StatusSolicitacao[]> = {
  NOVA: ["EM_ANDAMENTO", "REJEITADA"],
  EM_ANDAMENTO: ["AGUARDANDO_CLIENTE", "CONCLUIDA", "REJEITADA"],
  AGUARDANDO_CLIENTE: ["EM_ANDAMENTO", "CONCLUIDA", "REJEITADA"],
  CONCLUIDA: ["EM_ANDAMENTO"],
  REJEITADA: [],
};

export const ROTULO_TRANSICAO: Partial<Record<StatusSolicitacao, string>> = {
  EM_ANDAMENTO: "Aprovar e iniciar",
  AGUARDANDO_CLIENTE: "Pedir informação ao cliente",
  CONCLUIDA: "Concluir",
  REJEITADA: "Rejeitar",
};

export function eAberta(status: StatusSolicitacao): boolean {
  return (STATUS_SOLICITACAO_ABERTOS as readonly string[]).includes(status);
}
