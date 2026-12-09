import { z } from "zod";
import { AVISOS, TIPOS_RESCISAO, avisoAplicavel } from "@/lib/rescisoes";
import { lerMoeda } from "@/lib/validacao/cadastros";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const dataOpcional = z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida.");

const camposRescisao = {
  tipo: z.enum(TIPOS_RESCISAO, "Selecione o tipo de desligamento."),
  avisoPrevio: z.enum(AVISOS),
  dataAviso: dataOpcional,
  diasAviso: z.number().int().min(0).max(90, "Máximo de 90 dias.").nullable(),
  ultimoDia: z.string().regex(DATA_ISO, "Informe o último dia do contrato."),
  observacao: z.string().trim().max(500),
};

type CamposRescisao = { tipo: (typeof TIPOS_RESCISAO)[number]; avisoPrevio: (typeof AVISOS)[number]; dataAviso: string; diasAviso: number | null; ultimoDia: string };

function validarRescisao(d: CamposRescisao, ctx: z.RefinementCtx) {
  if (avisoAplicavel(d.tipo)) {
    if (d.avisoPrevio === "NAO_SE_APLICA") ctx.addIssue({ code: "custom", path: ["avisoPrevio"], message: "Informe se o aviso é trabalhado ou indenizado." });
    if (!d.dataAviso) ctx.addIssue({ code: "custom", path: ["dataAviso"], message: "Informe a data do aviso." });
    if (!d.diasAviso || d.diasAviso < 30) ctx.addIssue({ code: "custom", path: ["diasAviso"], message: "O aviso prévio tem no mínimo 30 dias." });
  }
  if (d.dataAviso && d.ultimoDia < d.dataAviso) ctx.addIssue({ code: "custom", path: ["ultimoDia"], message: "O último dia não pode ser antes do aviso." });
}

export const schemaRescisao = z
  .object({ colaboradorId: z.string().min(1, "Selecione o colaborador."), ...camposRescisao })
  .superRefine(validarRescisao);
export type DadosRescisao = z.infer<typeof schemaRescisao>;

/** Alteração de um processo em aberto e ainda não pago (o colaborador não muda). */
export const schemaAlterarRescisao = z.object({ id: z.string().min(1), ...camposRescisao }).superRefine(validarRescisao);
export type DadosAlterarRescisao = z.infer<typeof schemaAlterarRescisao>;

/** Correção de datas (inclusive de processos pagos ou concluídos), sempre com motivo. */
export const schemaCorrigirDatasRescisao = z
  .object({
    id: z.string().min(1),
    dataAviso: dataOpcional,
    ultimoDia: z.string().regex(DATA_ISO, "Informe o último dia do contrato."),
    pagoEm: dataOpcional,
    motivo: z.string().trim().min(10, "Descreva o motivo da correção (mínimo de 10 caracteres).").max(500),
  })
  .superRefine((d, ctx) => {
    if (d.dataAviso && d.ultimoDia < d.dataAviso) ctx.addIssue({ code: "custom", path: ["ultimoDia"], message: "O último dia não pode ser antes do aviso." });
  });
export type DadosCorrigirDatasRescisao = z.infer<typeof schemaCorrigirDatasRescisao>;

export const schemaIdRescisao = z.object({ id: z.string().min(1) });
export const schemaValorRescisao = z.object({
  id: z.string().min(1),
  valor: z.string().refine((v) => v.trim() === "" || lerMoeda(v) > 0, "Valor inválido."),
});
export const schemaPagamentoRescisao = z.object({ id: z.string().min(1), pagoEm: z.string().regex(DATA_ISO, "Informe a data do pagamento.") });
export const schemaCancelarRescisao = z.object({ id: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
