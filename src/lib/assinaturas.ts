// Assinatura de documentos por aceite no app. Sem dependências de servidor: usado também no cliente.
import type { Tom } from "@/components/status-badge";

export const STATUS_ASSINATURA = ["PENDENTE", "ASSINADO", "RECUSADO", "CANCELADO"] as const;
export type StatusAssinatura = (typeof STATUS_ASSINATURA)[number];

export const ROTULO_STATUS_ASSINATURA: Record<StatusAssinatura, string> = {
  PENDENTE: "Aguardando assinatura",
  ASSINADO: "Assinado",
  RECUSADO: "Recusado",
  CANCELADO: "Cancelado",
};

export const TOM_STATUS_ASSINATURA: Record<StatusAssinatura, Tom> = {
  PENDENTE: "atencao",
  ASSINADO: "ok",
  RECUSADO: "critico",
  CANCELADO: "neutro",
};

/** Texto do aceite exibido e gravado junto com a assinatura. */
export const TEXTO_ACEITE =
  "Declaro que li o documento por inteiro e concordo com o seu conteúdo. Assino eletronicamente com o meu login e a minha senha pessoais.";

/** IP do cliente a partir dos cabeçalhos do proxy (o primeiro da lista é o de origem). */
export function ipDaRequisicao(cabecalhos: { get(nome: string): string | null }): string | null {
  const encaminhado = cabecalhos.get("x-forwarded-for");
  const ip = encaminhado?.split(",")[0]?.trim() || cabecalhos.get("x-real-ip")?.trim() || "";
  return ip ? ip.slice(0, 64) : null;
}

/** SHA-256 abreviado para exibição (o completo fica no comprovante). */
export const hashCurto = (h: string | null | undefined) => (h ? `${h.slice(0, 12)}…${h.slice(-6)}` : "—");
