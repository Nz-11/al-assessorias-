import { z } from "zod";
import { TIPOS_DOCUMENTO } from "@/lib/documentos";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Campos de texto do envio de documento (o arquivo é validado à parte). */
export const schemaEnvioDocumento = z.object({
  empresaId: z.string().min(1, "Selecione a empresa."),
  colaboradorId: z.string(),
  solicitacaoId: z.string(),
  tipo: z.enum(TIPOS_DOCUMENTO, "Selecione o tipo."),
  nome: z.string().trim().min(2, "Informe um nome para o documento.").max(120),
  validade: z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida."),
  assinaturaPendente: z.enum(["true", "false"]),
});
