import "server-only";
import { db } from "@/lib/db";
import { paraIso, somarDias } from "@/lib/datas";
import { classificar, CRITERIOS, ROTULO_CLASSE, type Candidato, type ClasseMovimento } from "@/lib/conciliacao";

export type LinhaConciliacao = {
  id: string;
  data: Date;
  descricao: string;
  documento: string | null;
  valor: number; // com sinal
  linhaArquivo: number;
  arquivo: string;
  status: "PENDENTE" | "CONCILIADA" | "IGNORADA";
  motivoIgnorada: string | null;
  classe: ClasseMovimento | "CONCILIADA" | "CONCILIADA_DIFERENCA" | "IGNORADA";
  conciliacao?: { id: string; tipo: "AUTOMATICA" | "MANUAL"; criterio: string; diferencaValor: number; diferencaDias: number; criadoEm: Date; usuario: string | null; lancamento: { id: string; descricao: string; valor: number; tipo: "RECEITA" | "DESPESA" } };
  candidatos: (Candidato & { descricao: string; valor: number; dataRef: Date; status: string })[];
};

export type LancamentoCandidato = { id: string; descricao: string; tipo: "RECEITA" | "DESPESA"; valor: number; status: "PENDENTE" | "PAGO" | "CANCELADO"; dataRef: Date; vencimento: Date; pagamento: Date | null; contaBancariaId: string | null };

/** Tudo o que a tela de conciliação precisa para uma conta e um período (classificação feita aqui, no servidor). */
export async function dadosConciliacao(contaId: string, de: Date, ate: Date) {
  const conta = await db.contaBancaria.findUnique({ where: { id: contaId }, include: { empresa: { select: { nomeFantasia: true } } } });
  if (!conta) return null;

  const [movs, lancs, semMov, importacoes] = await Promise.all([
    db.movimentacaoBancaria.findMany({
      where: { contaBancariaId: contaId, data: { gte: de, lte: ate } },
      orderBy: [{ data: "asc" }, { linhaArquivo: "asc" }],
      include: {
        importacao: { select: { arquivoNome: true } },
        conciliacoes: {
          where: { desfeitaEm: null },
          include: { lancamento: { select: { id: true, descricao: true, valor: true, tipo: true } }, usuario: { select: { nome: true } } },
        },
      },
    }),
    // Candidatos: da mesma empresa, não cancelados, sem conciliação ativa, desta conta ou sem conta
    db.lancamentoFinanceiro.findMany({
      where: {
        empresaId: conta.empresaId,
        status: { not: "CANCELADO" },
        conciliacoes: { none: { desfeitaEm: null } },
        OR: [{ contaBancariaId: contaId }, { contaBancariaId: null }],
        AND: [
          {
            OR: [
              { pagamento: { gte: somarDias(de, -CRITERIOS.janelaDias), lte: somarDias(ate, CRITERIOS.janelaDias) } },
              { pagamento: null, vencimento: { gte: somarDias(de, -CRITERIOS.janelaDias), lte: somarDias(ate, CRITERIOS.janelaDias) } },
            ],
          },
        ],
      },
      select: { id: true, descricao: true, tipo: true, valor: true, status: true, vencimento: true, pagamento: true, contaBancariaId: true },
    }),
    // Pagos nesta conta, no período, sem movimentação conciliada
    db.lancamentoFinanceiro.findMany({
      where: { contaBancariaId: contaId, status: "PAGO", pagamento: { gte: de, lte: ate }, conciliacoes: { none: { desfeitaEm: null } } },
      select: { id: true, descricao: true, tipo: true, valor: true, pagamento: true, categoria: true },
      orderBy: { pagamento: "asc" },
    }),
    db.importacaoExtrato.findMany({
      where: { contaBancariaId: contaId },
      orderBy: { criadoEm: "desc" },
      take: 20,
      include: { usuario: { select: { nome: true } } },
    }),
  ]);

  const candidatos: LancamentoCandidato[] = lancs.map((l) => ({ ...l, valor: Number(l.valor), dataRef: l.pagamento ?? l.vencimento }));
  const porId = new Map(candidatos.map((l) => [l.id, l]));
  const pendentes = movs.filter((m) => m.status === "PENDENTE");
  const classes = new Map(
    classificar(
      pendentes.map((m) => ({ id: m.id, data: paraIso(m.data), valorCentavos: Math.round(Number(m.valor) * 100) })),
      candidatos.map((l) => ({ id: l.id, tipo: l.tipo, valorCentavos: Math.round(l.valor * 100), dataRef: paraIso(l.dataRef), descricao: l.descricao })),
    ).map((r) => [r.movimentoId, r]),
  );

  const linhas: LinhaConciliacao[] = movs.map((m) => {
    const c = m.conciliacoes[0];
    const base = {
      id: m.id,
      data: m.data,
      descricao: m.descricao,
      documento: m.documento,
      valor: Number(m.valor),
      linhaArquivo: m.linhaArquivo,
      arquivo: m.importacao.arquivoNome,
      status: m.status,
      motivoIgnorada: m.motivoIgnorada,
    };
    if (c) {
      const dv = Number(c.diferencaValor);
      return {
        ...base,
        classe: dv !== 0 || c.diferencaDias !== 0 ? "CONCILIADA_DIFERENCA" : "CONCILIADA",
        conciliacao: {
          id: c.id,
          tipo: c.tipo,
          criterio: c.criterio,
          diferencaValor: dv,
          diferencaDias: c.diferencaDias,
          criadoEm: c.criadoEm,
          usuario: c.usuario?.nome ?? null,
          lancamento: { ...c.lancamento, valor: Number(c.lancamento.valor) },
        },
        candidatos: [],
      };
    }
    if (m.status === "IGNORADA") return { ...base, classe: "IGNORADA", candidatos: [] };
    const r = classes.get(m.id);
    return {
      ...base,
      classe: r?.classe ?? "SEM_LANCAMENTO",
      candidatos: (r?.candidatos ?? []).map((k) => {
        const l = porId.get(k.lancamentoId)!;
        return { ...k, descricao: l.descricao, valor: l.valor, dataRef: l.dataRef, status: l.status };
      }),
    };
  });

  const resumo = Object.fromEntries(Object.keys(ROTULO_CLASSE).map((k) => [k, 0])) as Record<keyof typeof ROTULO_CLASSE, number>;
  for (const l of linhas) resumo[l.classe]++;
  resumo.SEM_MOVIMENTACAO = semMov.length;

  return {
    conta,
    linhas,
    candidatos,
    semMovimentacao: semMov.map((l) => ({ ...l, valor: Number(l.valor) })),
    importacoes,
    resumo,
    totais: {
      creditos: linhas.filter((l) => l.valor > 0).reduce((s, l) => s + l.valor, 0),
      debitos: linhas.filter((l) => l.valor < 0).reduce((s, l) => s + l.valor, 0),
    },
  };
}
