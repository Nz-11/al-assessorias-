// Schemas Zod do Financeiro. O formulário trabalha com strings; a normalização é feita no servidor.
import { z } from "zod";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { TIPOS_LANCAMENTO } from "@/lib/financeiro";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export const schemaLancamento = z
  .object({
    id: z.string().optional(),
    empresaId: z.string().min(1, "Selecione a empresa."),
    tipo: z.enum(TIPOS_LANCAMENTO, "Selecione o tipo."),
    descricao: z.string().trim().min(3, "Descreva o lançamento.").max(160),
    categoria: z.string().trim().min(1, "Selecione a categoria.").max(60),
    valor: z.string().refine((v) => {
      const n = lerMoeda(v);
      return n > 0 && n < 1_000_000_000_000;
    }, "Informe um valor maior que zero."),
    vencimento: z.string().regex(DATA_ISO, "Informe o vencimento."),
    pago: z.boolean(),
    pagamento: z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida."),
    observacao: z.string().trim().max(500),
    // Campos da estrutura completa (ignorados enquanto a migration não for aplicada)
    competencia: z.string().refine((v) => v === "" || /^\d{4}-(0[1-9]|1[0-2])$/.test(v), "Competência inválida."),
    contaBancariaId: z.string(),
    centroCustoId: z.string(),
  })
  .superRefine((d, ctx) => {
    if (d.pago && !d.pagamento) {
      ctx.addIssue({ code: "custom", path: ["pagamento"], message: "Informe a data do pagamento." });
    }
  });
export type DadosLancamento = z.infer<typeof schemaLancamento>;

export const schemaStatusLancamento = z
  .object({
    id: z.string().min(1),
    acao: z.enum(["PAGAR", "REABRIR", "CANCELAR"]),
    pagamento: z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida."),
  })
  .refine((d) => d.acao !== "PAGAR" || d.pagamento !== "", { path: ["pagamento"], message: "Informe a data do pagamento." });
export type DadosStatusLancamento = z.infer<typeof schemaStatusLancamento>;
