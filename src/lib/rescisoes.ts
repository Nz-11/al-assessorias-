// Regras e rótulos de Rescisões (sem dependências de servidor). Valores rescisórios NÃO são calculados aqui.
import type { AvisoPrevio, EtapaRescisao, TipoRescisao } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";
import { somarDias } from "@/lib/datas";

export const TIPOS_RESCISAO = ["SEM_JUSTA_CAUSA", "PEDIDO_DEMISSAO", "ACORDO_484A", "TERMINO_EXPERIENCIA", "JUSTA_CAUSA"] as const;
export const AVISOS = ["TRABALHADO", "INDENIZADO", "NAO_SE_APLICA"] as const;
export const ETAPAS_RESCISAO_FLUXO = ["AVISO_EM_CURSO", "EM_CALCULO", "CALCULO_CONFERIDO", "AGUARDANDO_PAGAMENTO", "HOMOLOGADA"] as const;
/** Etapas em aberto (lista segura para filtros antes da migration de status). */
export const ETAPAS_RESCISAO_ABERTAS = ["AVISO_EM_CURSO", "EM_CALCULO", "CALCULO_CONFERIDO", "AGUARDANDO_PAGAMENTO"] as const;

export const ROTULO_TIPO_RESCISAO: Record<TipoRescisao, string> = {
  SEM_JUSTA_CAUSA: "Dispensa sem justa causa",
  PEDIDO_DEMISSAO: "Pedido de demissão",
  ACORDO_484A: "Acordo (art. 484-A)",
  TERMINO_EXPERIENCIA: "Término do contrato de experiência",
  JUSTA_CAUSA: "Dispensa por justa causa",
};

export const ROTULO_AVISO: Record<AvisoPrevio, string> = {
  TRABALHADO: "Trabalhado",
  INDENIZADO: "Indenizado",
  NAO_SE_APLICA: "Não se aplica",
};

export const ROTULO_ETAPA_RESCISAO: Record<EtapaRescisao, string> = {
  AVISO_EM_CURSO: "Aviso em curso",
  EM_CALCULO: "Em cálculo",
  CALCULO_CONFERIDO: "Cálculo conferido",
  AGUARDANDO_PAGAMENTO: "Aguardando pagamento",
  HOMOLOGADA: "Concluída",
  CANCELADA: "Cancelada",
};

export const TOM_ETAPA_RESCISAO: Record<EtapaRescisao, Tom> = {
  AVISO_EM_CURSO: "info",
  EM_CALCULO: "atencao",
  CALCULO_CONFERIDO: "info",
  AGUARDANDO_PAGAMENTO: "atencao",
  HOMOLOGADA: "ok",
  CANCELADA: "neutro",
};

export function eRescisaoAberta(etapa: EtapaRescisao): boolean {
  return (ETAPAS_RESCISAO_ABERTAS as readonly string[]).includes(etapa);
}

export function proximaEtapaRescisao(etapa: EtapaRescisao): EtapaRescisao | null {
  const i = (ETAPAS_RESCISAO_FLUXO as readonly string[]).indexOf(etapa);
  return i >= 0 && i < ETAPAS_RESCISAO_FLUXO.length - 1 ? ETAPAS_RESCISAO_FLUXO[i + 1] : null;
}

/** Aviso prévio só existe na dispensa sem justa causa, no pedido de demissão e no acordo. */
export function avisoAplicavel(tipo: TipoRescisao): boolean {
  return tipo === "SEM_JUSTA_CAUSA" || tipo === "PEDIDO_DEMISSAO" || tipo === "ACORDO_484A";
}

/**
 * Dias de aviso prévio sugeridos (Lei 12.506/2011): 30 dias + 3 por ano completo, até 90,
 * na dispensa pelo empregador. No pedido de demissão, 30 dias.
 */
export function diasAvisoSugeridos(tipo: TipoRescisao, admissao: Date, dataAviso: Date): number | null {
  if (!avisoAplicavel(tipo)) return null;
  if (tipo === "PEDIDO_DEMISSAO") return 30;
  let anos = dataAviso.getUTCFullYear() - admissao.getUTCFullYear();
  if (dataAviso.getUTCMonth() < admissao.getUTCMonth() || (dataAviso.getUTCMonth() === admissao.getUTCMonth() && dataAviso.getUTCDate() < admissao.getUTCDate())) anos--;
  return Math.min(90, 30 + 3 * Math.max(0, anos));
}

/** Prazo de pagamento: até 10 dias contados do término do contrato (art. 477, §6º, CLT). */
export function prazoPagamentoRescisao(ultimoDia: Date): Date {
  return somarDias(ultimoDia, 10);
}
