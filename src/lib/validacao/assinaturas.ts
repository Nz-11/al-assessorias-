import { z } from "zod";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const id = z.string().min(1).max(64);

export const schemaOpcoesAssinatura = z.object({ documentoId: id });

export const schemaPedirAssinatura = z.object({
  documentoId: id,
  signatarioIds: z.array(id).min(1, "Escolha pelo menos uma pessoa.").max(20),
  prazo: z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida."),
  mensagem: z.string().trim().max(500),
});

export const schemaAssinar = z.object({
  id,
  concordo: z.literal(true, "Marque que leu e concorda com o documento."),
  senha: z.string().min(1, "Digite sua senha.").max(200),
});

export const schemaRecusar = z.object({ id, motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
export const schemaCancelarAssinatura = z.object({ id, motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
