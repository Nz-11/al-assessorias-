import "server-only";
// Criação de notas de fornecedor: usada pelo lançamento manual e pela importação de planilha.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { deIso } from "@/lib/datas";
import { CATEGORIA_FORNECEDORES, ORIGEM_NOTA_FORNECEDOR, ROTULO_CONDICAO, ROTULO_FORMA, type Condicao, type Forma } from "@/lib/contas-pagar";

export const MSG_MIGRATION_CONTAS_PAGAR =
  "Contas a pagar depende da migration 20261211000000_notas_fornecedor, que ainda não foi aplicada no banco. Nada foi gravado.";

/** Tabelas desta migration ausentes (o restante do financeiro pode existir). */
export function tabelaNotaAusente(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  const p2021 = typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2021";
  return p2021 || (/NotaFornecedor|CondicaoPagamento|FormaPagamento/.test(msg) && /does not exist|não existe/i.test(msg));
}

export type NovaNota = {
  empresaId: string;
  fornecedor: string;
  numero: string;
  totalCentavos: number;
  condicao: Condicao;
  formaPagamento: Forma;
  parcelas: { vencimento: string; centavos: number }[];
  observacao: string;
};

const chave = (fornecedor: string, numero: string) => `${fornecedor.trim().toLocaleLowerCase("pt-BR")}|${numero.trim()}`;

/** Chaves "fornecedor|número" de notas ativas da empresa já lançadas (para evitar duplicidade). */
export async function notasJaLancadas(empresaId: string, numeros: string[]): Promise<Set<string>> {
  if (numeros.length === 0) return new Set();
  const existentes = await db.notaFornecedor.findMany({ where: { empresaId, situacao: "ATIVA", numero: { in: [...new Set(numeros)] } }, select: { fornecedor: true, numero: true } });
  return new Set(existentes.map((n) => chave(n.fornecedor, n.numero)));
}
export const chaveNota = chave;

/** Grava a nota, uma DESPESA por parcela no Financeiro interno e o vínculo. Dentro da transação do chamador. */
export async function criarNotaFornecedor(
  tx: Prisma.TransactionClient,
  n: NovaNota,
  usuarioId: string,
  completa: boolean,
  origemAuditoria: "MANUAL" | "PLANILHA",
): Promise<string> {
  const total = n.parcelas.length;
  const forma = ROTULO_FORMA[n.formaPagamento];
  const nota = await tx.notaFornecedor.create({
    data: {
      empresaId: n.empresaId,
      fornecedor: n.fornecedor,
      numero: n.numero,
      valorTotal: (n.totalCentavos / 100).toFixed(2),
      condicao: n.condicao,
      formaPagamento: n.formaPagamento,
      observacao: n.observacao || null,
      criadoPorId: usuarioId,
    },
    select: { id: true },
  });
  for (const [i, p] of n.parcelas.entries()) {
    const vencimento = deIso(p.vencimento);
    const l = await tx.lancamentoFinanceiro.create({
      data: {
        empresaId: n.empresaId,
        tipo: "DESPESA",
        descricao: `NF ${n.numero} · ${n.fornecedor}${total > 1 ? ` (${i + 1}/${total})` : ""}`,
        categoria: CATEGORIA_FORNECEDORES,
        valor: (p.centavos / 100).toFixed(2),
        vencimento,
        observacao: `${ROTULO_CONDICAO[n.condicao]} · ${forma}`,
        criadoPorId: usuarioId,
        ...(completa ? { origem: ORIGEM_NOTA_FORNECEDOR, competencia: new Date(Date.UTC(vencimento.getUTCFullYear(), vencimento.getUTCMonth(), 1)) } : {}),
      },
      select: { id: true },
    });
    await tx.parcelaNotaFornecedor.create({ data: { notaId: nota.id, numero: i + 1, lancamentoId: l.id } });
  }
  await registrarAuditoria(
    {
      usuarioId,
      empresaId: n.empresaId,
      entidade: "NotaFornecedor",
      entidadeId: nota.id,
      acao: "CRIAR",
      depois: { fornecedor: n.fornecedor, numero: n.numero, valorTotal: n.totalCentavos / 100, condicao: n.condicao, formaPagamento: n.formaPagamento, parcelas: n.parcelas, origem: origemAuditoria },
    },
    tx,
  );
  return nota.id;
}
