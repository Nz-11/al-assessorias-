// Tipos, categorias e regras de pendência de documentos (sem dependências de servidor).
import type { TipoDocumento } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";
import { diasEntre } from "@/lib/datas";

export const TIPOS_DOCUMENTO = [
  "RG_CPF",
  "COMPROVANTE_RESIDENCIA",
  "CTPS",
  "CERTIDAO",
  "CONTRATO",
  "FICHA_REGISTRO",
  "ASO",
  "ATESTADO",
  "RECIBO_FERIAS",
  "TRCT",
  "OUTRO",
] as const;

export const ROTULO_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  RG_CPF: "RG e CPF",
  COMPROVANTE_RESIDENCIA: "Comprovante de residência",
  CTPS: "CTPS",
  CERTIDAO: "Certidão",
  CONTRATO: "Contrato de trabalho",
  FICHA_REGISTRO: "Ficha de registro",
  ASO: "ASO",
  ATESTADO: "Atestado",
  RECIBO_FERIAS: "Recibo de férias",
  TRCT: "TRCT",
  OUTRO: "Outro",
};

export const CATEGORIAS_DOCUMENTO = ["pessoais", "contratuais", "saude", "ferias_rescisao", "outros"] as const;
export type CategoriaDocumento = (typeof CATEGORIAS_DOCUMENTO)[number];

export const ROTULO_CATEGORIA_DOCUMENTO: Record<CategoriaDocumento, string> = {
  pessoais: "Pessoais",
  contratuais: "Contratuais",
  saude: "Saúde ocupacional",
  ferias_rescisao: "Férias e rescisão",
  outros: "Outros",
};

export const CATEGORIA_DO_TIPO_DOCUMENTO: Record<TipoDocumento, CategoriaDocumento> = {
  RG_CPF: "pessoais",
  COMPROVANTE_RESIDENCIA: "pessoais",
  CTPS: "pessoais",
  CERTIDAO: "pessoais",
  CONTRATO: "contratuais",
  FICHA_REGISTRO: "contratuais",
  ASO: "saude",
  ATESTADO: "saude",
  RECIBO_FERIAS: "ferias_rescisao",
  TRCT: "ferias_rescisao",
  OUTRO: "outros",
};

/** Documentos que todo vínculo ativo deve ter no arquivo digital. */
export const OBRIGATORIOS_COLABORADOR: TipoDocumento[] = ["RG_CPF", "CTPS", "COMPROVANTE_RESIDENCIA", "CONTRATO", "FICHA_REGISTRO", "ASO"];

/** Tipos com validade usual (o campo é sugerido no envio). */
export const TIPOS_COM_VALIDADE: TipoDocumento[] = ["ASO", "CERTIDAO", "OUTRO"];

export type SituacaoValidade = "VENCIDO" | "VENCENDO" | "VALIDO" | "SEM_VALIDADE";

export function situacaoValidade(validade: Date | null, hoje: Date, janela = 30): SituacaoValidade {
  if (!validade) return "SEM_VALIDADE";
  const d = diasEntre(hoje, validade);
  if (d < 0) return "VENCIDO";
  if (d <= janela) return "VENCENDO";
  return "VALIDO";
}

export const ROTULO_VALIDADE: Record<SituacaoValidade, string> = {
  VENCIDO: "Vencido",
  VENCENDO: "Vence em breve",
  VALIDO: "Válido",
  SEM_VALIDADE: "Sem validade",
};

export const TOM_VALIDADE: Record<SituacaoValidade, Tom> = {
  VENCIDO: "critico",
  VENCENDO: "atencao",
  VALIDO: "ok",
  SEM_VALIDADE: "neutro",
};

/**
 * Pendências de um colaborador: tipos obrigatórios ausentes e obrigatórios cujo
 * documento mais recente está vencido.
 */
export function pendenciasDoColaborador(
  docs: { tipo: TipoDocumento; validade: Date | null; criadoEm: Date }[],
  hoje: Date,
): { tipo: TipoDocumento; motivo: "AUSENTE" | "VENCIDO" }[] {
  const r: { tipo: TipoDocumento; motivo: "AUSENTE" | "VENCIDO" }[] = [];
  for (const tipo of OBRIGATORIOS_COLABORADOR) {
    const doTipo = docs.filter((d) => d.tipo === tipo).sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime());
    if (doTipo.length === 0) r.push({ tipo, motivo: "AUSENTE" });
    else if (situacaoValidade(doTipo[0].validade, hoje) === "VENCIDO") r.push({ tipo, motivo: "VENCIDO" });
  }
  return r;
}

export const MIME_PERMITIDOS: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
};
export const TAMANHO_MAXIMO = 10 * 1024 * 1024; // 10 MB

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}
