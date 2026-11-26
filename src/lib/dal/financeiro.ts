import "server-only";
import { cache } from "react";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/**
 * Estrutura do Financeiro no banco:
 * - `lancamentos`: tabela LancamentoFinanceiro (migration 20261124000000).
 * - `completa`: contas, conciliação e notas (migration 20261124020000).
 * As telas e ações se adaptam: sem a estrutura completa, os lançamentos básicos
 * continuam funcionando e as áreas novas mostram o aviso de estrutura pendente.
 */
export const estruturaFinanceira = cache(async (): Promise<{ lancamentos: boolean; completa: boolean }> => {
  const [r] = await db.$queryRaw<{ lancamentos: boolean; completa: boolean }[]>`
    select to_regclass('public."LancamentoFinanceiro"') is not null as lancamentos,
           to_regclass('public."NotaFiscal"') is not null
             and to_regclass('public."Conciliacao"') is not null
             and exists (select 1 from information_schema.columns
                         where table_schema = 'public' and table_name = 'LancamentoFinanceiro' and column_name = 'origem') as completa`;
  return { lancamentos: !!r?.lancamentos, completa: !!r?.lancamentos && !!r?.completa };
});

export function tabelaFinanceiroAusente(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2021" || e.code === "P2022")) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return /does not exist|não existe/i.test(msg) && /Lancamento|ContaBancaria|NotaFiscal|Conciliacao|Movimentacao|CentroCusto|CategoriaFinanceira|ImportacaoExtrato/.test(msg);
}

export const MSG_ESTRUTURA_BASICA = "O módulo financeiro aguarda a aplicação da migration no banco. Nada foi gravado.";
export const MSG_ESTRUTURA_COMPLETA =
  "Esta função depende da migration 20261124020000_financeiro_conciliacao_notas, que ainda não foi aplicada. Nada foi gravado.";

/** Colunas que existem desde a primeira migration (seguras em qualquer estado do banco). */
export const CAMPOS_BASE = {
  id: true,
  empresaId: true,
  tipo: true,
  descricao: true,
  categoria: true,
  valor: true,
  vencimento: true,
  pagamento: true,
  status: true,
  observacao: true,
  criadoEm: true,
} satisfies Prisma.LancamentoFinanceiroSelect;

export type LancamentoLista = {
  id: string;
  empresaId: string;
  empresa: { nomeFantasia: string; corAba: string };
  tipo: "RECEITA" | "DESPESA";
  descricao: string;
  categoria: string;
  valor: number;
  vencimento: Date;
  pagamento: Date | null;
  status: "PENDENTE" | "PAGO" | "CANCELADO";
  observacao: string | null;
  // Só preenchidos com a estrutura completa
  competencia?: Date | null;
  contaBancariaId?: string | null;
  conta?: string | null;
  centroCustoId?: string | null;
  centroCusto?: string | null;
  notaFiscalId?: string | null;
  nota?: string | null;
  origem?: string | null;
  conciliado?: boolean;
};

export type FiltroLancamentos = {
  base?: "vencimento" | "competencia" | "pagamento";
  contaBancariaId?: string;
  centroCustoId?: string;
};

/** Lançamentos do intervalo (pela data escolhida), já limitados às empresas permitidas. null = estrutura pendente. */
export async function listarLancamentos(empresaIds: string[], de: Date, ate: Date, filtro: FiltroLancamentos = {}): Promise<LancamentoLista[] | null> {
  if (empresaIds.length === 0) return [];
  const { lancamentos, completa } = await estruturaFinanceira();
  if (!lancamentos) return null;
  const base = completa ? (filtro.base ?? "vencimento") : filtro.base === "pagamento" ? "pagamento" : "vencimento";
  const where: Prisma.LancamentoFinanceiroWhereInput = { empresaId: { in: empresaIds }, [base]: { gte: de, lte: ate } };
  if (completa && filtro.contaBancariaId) where.contaBancariaId = filtro.contaBancariaId;
  if (completa && filtro.centroCustoId) where.centroCustoId = filtro.centroCustoId;
  try {
    if (!completa) {
      const linhas = await db.lancamentoFinanceiro.findMany({
        where,
        orderBy: [{ vencimento: "asc" }, { criadoEm: "asc" }],
        select: { ...CAMPOS_BASE, empresa: { select: { nomeFantasia: true, corAba: true } } },
      });
      return linhas.map((l) => ({ ...l, valor: Number(l.valor.toString()) }));
    }
    const linhas = await db.lancamentoFinanceiro.findMany({
      where,
      orderBy: [{ vencimento: "asc" }, { criadoEm: "asc" }],
      select: {
        ...CAMPOS_BASE,
        empresa: { select: { nomeFantasia: true, corAba: true } },
        competencia: true,
        contaBancariaId: true,
        centroCustoId: true,
        notaFiscalId: true,
        origem: true,
        contaBancaria: { select: { nome: true } },
        centroCusto: { select: { nome: true } },
        notaFiscal: { select: { numero: true, serie: true, nomeParte: true } },
        conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
      },
    });
    return linhas.map((l) => ({
      ...l,
      valor: Number(l.valor.toString()),
      conta: l.contaBancaria?.nome ?? null,
      centroCusto: l.centroCusto?.nome ?? null,
      nota: l.notaFiscal ? `NF ${l.notaFiscal.numero}${l.notaFiscal.serie ? `/${l.notaFiscal.serie}` : ""} · ${l.notaFiscal.nomeParte}` : null,
      conciliado: l.conciliacoes.length > 0,
    }));
  } catch (e) {
    if (tabelaFinanceiroAusente(e)) return null;
    throw e;
  }
}

/** Pendências vencidas antes do período (para o alerta da tela). null = estrutura pendente. */
export async function pendenciasAnteriores(empresaIds: string[], antesDe: Date): Promise<{ quantidade: number; valor: number } | null> {
  if (empresaIds.length === 0) return { quantidade: 0, valor: 0 };
  if (!(await estruturaFinanceira()).lancamentos) return null;
  try {
    const r = await db.lancamentoFinanceiro.aggregate({
      where: { empresaId: { in: empresaIds }, status: "PENDENTE", vencimento: { lt: antesDe } },
      _count: { _all: true },
      _sum: { valor: true },
    });
    return { quantidade: r._count._all, valor: Number(r._sum.valor?.toString() ?? 0) };
  } catch (e) {
    if (tabelaFinanceiroAusente(e)) return null;
    throw e;
  }
}

/** Cadastros auxiliares da empresa (vazios sem a estrutura completa). */
export async function cadastrosFinanceiros(empresaIds: string[]) {
  const { completa } = await estruturaFinanceira();
  if (!completa || empresaIds.length === 0) return { contas: [], centros: [], categorias: [] };
  const [contas, centros, categorias] = await Promise.all([
    db.contaBancaria.findMany({ where: { empresaId: { in: empresaIds } }, orderBy: [{ ativa: "desc" }, { nome: "asc" }] }),
    db.centroCusto.findMany({ where: { empresaId: { in: empresaIds } }, orderBy: [{ ativo: "desc" }, { nome: "asc" }] }),
    db.categoriaFinanceira.findMany({ where: { empresaId: { in: empresaIds } }, orderBy: [{ tipo: "asc" }, { nome: "asc" }] }),
  ]);
  return { contas, centros, categorias };
}
