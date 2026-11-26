// Schemas de contas bancárias, centros de custo, categorias, conciliação e notas fiscais.
import { z } from "zod";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { soDigitos } from "@/lib/validacao/documentos";
import { chaveAcessoValida, documentoValido, MODELOS_NOTA, TIPOS_NOTA } from "@/lib/notas";
import { TIPOS_LANCAMENTO } from "@/lib/financeiro";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const dataOpcional = z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida.");

export const schemaContaBancaria = z.object({
  id: z.string().optional(),
  empresaId: z.string().min(1, "Selecione a empresa."),
  nome: z.string().trim().min(2, "Dê um nome à conta.").max(60),
  banco: z.string().trim().min(2, "Informe o banco.").max(60),
  agencia: z.string().trim().max(20),
  numero: z.string().trim().max(30),
  saldoInicial: z.string().refine((v) => v.trim() === "" || !Number.isNaN(lerMoeda(v.replace(/^-/, ""))), "Valor inválido."),
  dataSaldoInicial: dataOpcional,
});
export type DadosContaBancaria = z.infer<typeof schemaContaBancaria>;

export const schemaNomeSimples = z.object({
  empresaId: z.string().min(1, "Selecione a empresa."),
  nome: z.string().trim().min(2, "Informe o nome.").max(60),
});
export const schemaCategoria = schemaNomeSimples.extend({ tipo: z.enum(TIPOS_LANCAMENTO) });
export const schemaAlternar = z.object({ id: z.string().min(1), ativo: z.boolean() });

// ───────────── Conciliação ─────────────

export const schemaConciliar = z.object({
  movimentacaoId: z.string().min(1),
  lancamentoId: z.string().min(1),
  /** Confirma explicitamente diferença de valor ou de data. */
  aceitarDiferenca: z.boolean(),
  registrarPagamento: z.boolean(),
  vincularConta: z.boolean(),
  observacao: z.string().trim().max(500),
});
export const schemaConfirmarSugestoes = z.object({
  contaBancariaId: z.string().min(1),
  pares: z.array(z.object({ movimentacaoId: z.string().min(1), lancamentoId: z.string().min(1) })).min(1, "Selecione ao menos uma sugestão.").max(500),
  registrarPagamento: z.boolean(),
  vincularConta: z.boolean(),
});
export const schemaDesfazer = z.object({ conciliacaoId: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
export const schemaIgnorarMov = z.object({ movimentacaoId: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(300) });
export const schemaReativarMov = z.object({ movimentacaoId: z.string().min(1) });
export const schemaLancamentoDaMov = z.object({
  movimentacaoId: z.string().min(1),
  descricao: z.string().trim().min(3, "Descreva o lançamento.").max(160),
  categoria: z.string().trim().min(1, "Selecione a categoria.").max(60),
  centroCustoId: z.string(),
});

// ───────────── Notas fiscais ─────────────

export const schemaNotaFiscal = z
  .object({
    id: z.string().optional(),
    empresaId: z.string().min(1, "Selecione a empresa."),
    tipo: z.enum(TIPOS_NOTA),
    modelo: z.enum(MODELOS_NOTA),
    numero: z.string().trim().regex(/^\d{1,15}$/, "Número com até 15 dígitos."),
    serie: z.string().trim().regex(/^[0-9A-Za-z]{0,5}$/, "Série inválida."),
    chaveAcesso: z.string().refine((v) => soDigitos(v) === "" || chaveAcessoValida(v), "Chave de acesso inválida (44 dígitos com dígito verificador)."),
    cnpjEmitente: z.string().refine(documentoValido, "CNPJ/CPF inválido."),
    cnpjDestinatario: z.string().refine(documentoValido, "CNPJ/CPF inválido."),
    nomeParte: z.string().trim().min(2, "Informe o nome.").max(120),
    emissao: z.string().regex(DATA_ISO, "Informe a data de emissão."),
    vencimento: dataOpcional,
    valorTotal: z.string().refine((v) => lerMoeda(v) > 0, "Informe um valor maior que zero."),
    observacao: z.string().trim().max(500),
  })
  .superRefine((d, ctx) => {
    if (d.vencimento && d.vencimento < d.emissao) ctx.addIssue({ code: "custom", path: ["vencimento"], message: "Vencimento antes da emissão." });
    if (soDigitos(d.cnpjEmitente) === soDigitos(d.cnpjDestinatario)) ctx.addIssue({ code: "custom", path: ["cnpjDestinatario"], message: "Emitente e destinatário iguais." });
  });
export type DadosNotaFiscal = z.infer<typeof schemaNotaFiscal>;

export const schemaCancelarNota = z.object({ id: z.string().min(1), motivo: z.string().trim().min(3, "Informe o motivo.").max(500) });
export const schemaLancamentoDaNota = z.object({
  notaFiscalId: z.string().min(1),
  categoria: z.string().trim().min(1, "Selecione a categoria.").max(60),
  vencimento: z.string().regex(DATA_ISO, "Informe o vencimento."),
  contaBancariaId: z.string(),
  centroCustoId: z.string(),
});
export const schemaVincularNota = z.object({ notaFiscalId: z.string().min(1), lancamentoId: z.string().min(1) });
export const schemaDesvincularNota = z.object({ lancamentoId: z.string().min(1) });
