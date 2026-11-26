// Rótulos e categorias da central de alertas (sem dependências de servidor).
import type { StatusAlerta, TipoAlerta } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";

export const CATEGORIAS_ALERTA = ["ferias", "experiencia", "afastamento", "documentos", "rescisao", "obrigacao", "admissao", "solicitacao"] as const;
export type CategoriaAlerta = (typeof CATEGORIAS_ALERTA)[number];

export const ROTULO_CATEGORIA_ALERTA: Record<CategoriaAlerta, string> = {
  ferias: "Férias",
  experiencia: "Experiência",
  afastamento: "Afastamentos",
  documentos: "Documentos",
  rescisao: "Rescisões",
  obrigacao: "Obrigações",
  admissao: "Admissões",
  solicitacao: "Solicitações",
};

export const CATEGORIA_DO_TIPO: Record<TipoAlerta, CategoriaAlerta> = {
  FERIAS_VENCENDO: "ferias",
  FERIAS_VENCIDA: "ferias",
  AVISO_FERIAS: "ferias",
  PAGAMENTO_FERIAS: "ferias",
  EXPERIENCIA_1: "experiencia",
  EXPERIENCIA_2: "experiencia",
  ASO_VENCENDO: "documentos",
  ASO_RETORNO: "afastamento",
  RETORNO_AFASTAMENTO: "afastamento",
  PAGAMENTO_RESCISAO: "rescisao",
  DOCUMENTO_VENCENDO: "documentos",
  OBRIGACAO: "obrigacao",
};

export const ROTULO_TIPO_ALERTA: Record<TipoAlerta, string> = {
  FERIAS_VENCENDO: "Férias a vencer",
  FERIAS_VENCIDA: "Férias vencidas",
  AVISO_FERIAS: "Aviso de férias",
  PAGAMENTO_FERIAS: "Pagamento de férias",
  EXPERIENCIA_1: "Fim do 1º período de experiência",
  EXPERIENCIA_2: "Fim da prorrogação de experiência",
  ASO_VENCENDO: "ASO a vencer",
  ASO_RETORNO: "ASO de retorno",
  RETORNO_AFASTAMENTO: "Retorno de afastamento",
  PAGAMENTO_RESCISAO: "Pagamento de rescisão",
  DOCUMENTO_VENCENDO: "Documento a vencer",
  OBRIGACAO: "Obrigação",
};

export const ROTULO_STATUS_ALERTA: Record<StatusAlerta, string> = {
  PENDENTE: "Pendente",
  CONCLUIDO: "Concluído",
  IGNORADO: "Ignorado",
};

/** Tom pelo prazo: vencido = crítico; até 3 dias = atenção; depois = info. */
export function tomDoPrazo(diasRestantes: number): Tom {
  if (diasRestantes < 0) return "critico";
  if (diasRestantes <= 3) return "atencao";
  return "info";
}

export function textoPrazo(diasRestantes: number): string {
  if (diasRestantes < 0) return `venceu há ${-diasRestantes} ${diasRestantes === -1 ? "dia" : "dias"}`;
  if (diasRestantes === 0) return "vence hoje";
  if (diasRestantes === 1) return "vence amanhã";
  return `em ${diasRestantes} dias`;
}
