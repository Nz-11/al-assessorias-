import { z } from "zod";
import { CONDICOES, FORMAS, MAX_PARCELAS, paraCentavos } from "@/lib/contas-pagar";
import { lerMoeda } from "@/lib/validacao/cadastros";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const valido = (v: string) => Number.isFinite(lerMoeda(v)) && lerMoeda(v) > 0;

export const schemaNotaFornecedor = z
  .object({
    empresaId: z.string().min(1, "Selecione a empresa."),
    fornecedor: z.string().trim().min(2, "Informe o fornecedor.").max(120),
    numero: z.string().trim().min(1, "Informe o número da nota.").max(30),
    valorTotal: z.string().refine(valido, "Informe um valor maior que zero."),
    condicao: z.enum(CONDICOES, "Selecione à vista ou parcelado."),
    formaPagamento: z.enum(FORMAS, "Selecione a forma de pagamento."),
    parcelas: z
      .array(z.object({ vencimento: z.string().regex(DATA_ISO, "Informe o vencimento."), valor: z.string().refine(valido, "Valor inválido.") }))
      .min(1, "Informe o vencimento.")
      .max(MAX_PARCELAS, `No máximo ${MAX_PARCELAS} parcelas.`),
    observacao: z.string().trim().max(500),
  })
  .superRefine((d, ctx) => {
    if (d.condicao === "A_VISTA" && d.parcelas.length !== 1) ctx.addIssue({ code: "custom", path: ["parcelas"], message: "À vista tem um único vencimento." });
    if (d.condicao === "PARCELADO" && d.parcelas.length < 2) ctx.addIssue({ code: "custom", path: ["parcelas"], message: "Parcelado precisa de pelo menos 2 parcelas." });
    if (!valido(d.valorTotal) || d.parcelas.some((p) => !valido(p.valor))) return;
    const soma = d.parcelas.reduce((s, p) => s + paraCentavos(lerMoeda(p.valor)), 0);
    if (soma !== paraCentavos(lerMoeda(d.valorTotal))) ctx.addIssue({ code: "custom", path: ["parcelas"], message: "A soma das parcelas precisa ser igual ao valor total da nota." });
  });
export type DadosNotaFornecedor = z.infer<typeof schemaNotaFornecedor>;

export const schemaCancelarNotaFornecedor = z.object({ id: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
