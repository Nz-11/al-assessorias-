import { z } from "zod";
import { TIPOS_AFASTAMENTO } from "@/lib/ferias";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const data = (msg = "Informe a data.") => z.string().regex(DATA_ISO, msg);
const dataOpcional = z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida.");

export const schemaFerias = z.object({
  colaboradorId: z.string().min(1, "Selecione o colaborador."),
  periodoInicio: data("Selecione o período aquisitivo."),
  inicio: data("Informe o início das férias."),
  dias: z.number("Informe os dias.").int().min(5, "Mínimo de 5 dias.").max(30, "Máximo de 30 dias."),
  abono: z.boolean(),
  diasAbono: z.number().int().min(0).max(10, "Máximo de 10 dias."),
});
export type DadosFerias = z.infer<typeof schemaFerias>;

export const schemaStatusFerias = z.object({
  id: z.string().min(1),
  para: z.enum(["AVISADA", "PAGA", "EM_GOZO", "CONCLUIDA"]),
});

export const schemaCancelarFerias = z.object({ id: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });

export const schemaAfastamento = z
  .object({
    colaboradorId: z.string().min(1, "Selecione o colaborador."),
    tipo: z.enum(TIPOS_AFASTAMENTO, "Selecione o motivo."),
    inicio: data("Informe o início."),
    retornoPrevisto: dataOpcional,
    cid: z.string().trim().max(10, "CID com até 10 caracteres."),
    numeroCat: z.string().trim().max(30),
    exigeAsoRetorno: z.boolean(),
    observacao: z.string().trim().max(500),
  })
  .superRefine((d, ctx) => {
    if (d.retornoPrevisto && d.retornoPrevisto <= d.inicio) {
      ctx.addIssue({ code: "custom", path: ["retornoPrevisto"], message: "O retorno deve ser depois do início." });
    }
    if (d.tipo === "ACIDENTE_TRABALHO" && !d.numeroCat) {
      ctx.addIssue({ code: "custom", path: ["numeroCat"], message: "Informe o número da CAT." });
    }
  });
export type DadosAfastamento = z.infer<typeof schemaAfastamento>;

export const schemaRetornoPrevisto = z.object({ id: z.string().min(1), retornoPrevisto: data("Informe a nova data.") });
export const schemaRetornoEfetivo = z.object({ id: z.string().min(1), retornoEfetivo: data("Informe a data do retorno.") });
