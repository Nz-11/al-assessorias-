// Regras e rótulos de Admissões (sem dependências de servidor).
import type { EtapaAdmissao } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";

/** Etapas do fluxo, em ordem. CANCELADA fica fora do fluxo. */
export const ETAPAS_FLUXO = ["DOCUMENTACAO", "EXAME_ADMISSIONAL", "CONTRATO_ESOCIAL", "CONCLUIDA"] as const;
/** Etapas em andamento (seguras para usar em filtros do banco antes da migration de status). */
export const ETAPAS_ABERTAS = ["DOCUMENTACAO", "EXAME_ADMISSIONAL", "CONTRATO_ESOCIAL"] as const;

export const ROTULO_ETAPA_ADMISSAO: Record<EtapaAdmissao, string> = {
  DOCUMENTACAO: "Documentação",
  EXAME_ADMISSIONAL: "Exame admissional",
  CONTRATO_ESOCIAL: "Contrato e eSocial",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

export const TOM_ETAPA_ADMISSAO: Record<EtapaAdmissao, Tom> = {
  DOCUMENTACAO: "atencao",
  EXAME_ADMISSIONAL: "info",
  CONTRATO_ESOCIAL: "info",
  CONCLUIDA: "ok",
  CANCELADA: "neutro",
};

/** Checklist criado com cada admissão. Itens extras podem ser incluídos em cada etapa. */
export const CHECKLIST_PADRAO: Record<(typeof ETAPAS_ABERTAS)[number], string[]> = {
  DOCUMENTACAO: [
    "Documento de identidade e CPF",
    "Carteira de Trabalho Digital (consulta)",
    "Comprovante de residência",
    "PIS/NIS",
    "Documentos dos dependentes (se houver)",
    "Dados bancários para pagamento",
  ],
  EXAME_ADMISSIONAL: ["ASO admissional emitido com resultado apto"],
  CONTRATO_ESOCIAL: [
    "Contrato de trabalho (e de experiência) assinado",
    "Ficha de registro preenchida",
    "Evento S-2200 enviado ao eSocial (até o dia anterior ao início)",
  ],
};

export function eAberta(etapa: EtapaAdmissao): etapa is (typeof ETAPAS_ABERTAS)[number] {
  return (ETAPAS_ABERTAS as readonly string[]).includes(etapa);
}

export function proximaEtapa(etapa: EtapaAdmissao): EtapaAdmissao | null {
  const i = (ETAPAS_FLUXO as readonly string[]).indexOf(etapa);
  return i >= 0 && i < ETAPAS_FLUXO.length - 1 ? ETAPAS_FLUXO[i + 1] : null;
}
