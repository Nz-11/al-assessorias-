import "server-only";
import { db } from "@/lib/db";
import { formatarDataHora } from "@/lib/datas";
import { ROTULO_CLASSE } from "@/lib/conciliacao";
import { ROTULO_TIPO_LANCAMENTO, rotuloSituacao, situacaoLancamento } from "@/lib/financeiro";
import { formatarDocumento, ROTULO_FIN_NOTA, ROTULO_SITUACAO_NOTA, ROTULO_TIPO_NOTA } from "@/lib/notas";
import type { PlanilhaSaida } from "@/lib/planilhas/xlsx";
import { dadosConciliacao } from "@/lib/dal/conciliacao";
import { listarLancamentos } from "@/lib/dal/financeiro";
import { listarNotas, type FiltroNotas } from "@/lib/dal/notas";

const iso = (d: Date) => d.toISOString().slice(0, 10);

function resumo(titulo: string, linhas: [string, string | number | Date | null][]): PlanilhaSaida {
  return { nome: "Resumo", colunas: [{ titulo, largura: 36 }, { titulo: "", largura: 50 }], linhas };
}

/** Cabeçalho comum: empresa, período, geração e usuário (rastreabilidade). */
function cabecalho(empresa: string, de: Date, ate: Date, usuario: string): [string, string | Date][] {
  return [
    ["Empresa", empresa],
    ["Período", `${iso(de).split("-").reverse().join("/")} a ${iso(ate).split("-").reverse().join("/")}`],
    ["Gerado em", formatarDataHora(new Date())],
    ["Gerado por", usuario],
    ["Origem", "AL Assessorias · dados do banco no momento da exportação"],
  ];
}

export async function planilhasConciliacao(contaId: string, de: Date, ate: Date, usuario: string, somentePendencias: boolean): Promise<{ planilhas: PlanilhaSaida[]; empresa: string; conta: string } | null> {
  const d = await dadosConciliacao(contaId, de, ate);
  if (!d) return null;
  const linhas = somentePendencias ? d.linhas.filter((l) => !["CONCILIADA", "IGNORADA"].includes(l.classe)) : d.linhas;
  const movs: PlanilhaSaida = {
    nome: somentePendencias ? "Divergências e pendências" : "Movimentações",
    colunas: [
      { titulo: "Data", tipo: "data", largura: 14 },
      { titulo: "Descrição (extrato)", largura: 44 },
      { titulo: "Documento", largura: 14 },
      { titulo: "Valor", tipo: "moeda", largura: 14 },
      { titulo: "Classificação", largura: 32 },
      { titulo: "Lançamento", largura: 40 },
      { titulo: "Critério", largura: 50 },
      { titulo: "Diferença de valor", tipo: "moeda", largura: 16 },
      { titulo: "Diferença (dias)", tipo: "inteiro", largura: 14 },
      { titulo: "Conciliado por", largura: 20 },
      { titulo: "Arquivo de origem", largura: 30 },
      { titulo: "Linha no arquivo", tipo: "inteiro", largura: 14 },
    ],
    linhas: linhas.map((l) => {
      const c = l.conciliacao;
      const cand = l.candidatos[0];
      return [
        l.data,
        l.descricao,
        l.documento,
        l.valor,
        ROTULO_CLASSE[l.classe],
        c ? c.lancamento.descricao : cand ? `${l.candidatos.length > 1 ? `${l.candidatos.length} possibilidades: ` : "Possível: "}${cand.descricao}` : l.motivoIgnorada ? `Ignorada: ${l.motivoIgnorada}` : "",
        c ? c.criterio : cand ? cand.criterio : "",
        c ? c.diferencaValor : cand ? cand.diferencaCentavos / 100 : null,
        c ? c.diferencaDias : cand ? cand.diferencaDias : null,
        c ? `${c.usuario ?? ""} (${c.tipo === "AUTOMATICA" ? "sugestão confirmada" : "manual"})` : "",
        l.arquivo,
        l.linhaArquivo,
      ];
    }),
  };
  const semMov: PlanilhaSaida = {
    nome: "Lançamentos sem movimentação",
    colunas: [
      { titulo: "Pagamento", tipo: "data", largura: 14 },
      { titulo: "Descrição", largura: 44 },
      { titulo: "Tipo", largura: 10 },
      { titulo: "Categoria", largura: 24 },
      { titulo: "Valor", tipo: "moeda", largura: 14 },
    ],
    linhas: d.semMovimentacao.map((l) => [l.pagamento, l.descricao, ROTULO_TIPO_LANCAMENTO[l.tipo], l.categoria, l.tipo === "RECEITA" ? l.valor : -l.valor]),
  };
  const conta = `${d.conta.nome} (${d.conta.banco}${d.conta.agencia ? ` ag. ${d.conta.agencia}` : ""}${d.conta.numero ? ` cc ${d.conta.numero}` : ""})`;
  const res = resumo("Conciliação bancária", [
    ...cabecalho(d.conta.empresa.nomeFantasia, de, ate, usuario),
    ["Conta", conta],
    ["Movimentações no período", d.linhas.length],
    ...(Object.entries(d.resumo).filter(([, v]) => v > 0).map(([k, v]) => [ROTULO_CLASSE[k as keyof typeof ROTULO_CLASSE], v]) as [string, number][]),
    ["Total de créditos", d.totais.creditos],
    ["Total de débitos", d.totais.debitos],
  ]);
  return { planilhas: [res, movs, semMov], empresa: d.conta.empresa.nomeFantasia, conta: d.conta.nome };
}

export async function planilhasLancamentos(empresas: { id: string; nomeFantasia: string }[], de: Date, ate: Date, usuario: string, hoje: Date, base: "vencimento" | "competencia" | "pagamento") {
  const lista = (await listarLancamentos(empresas.map((e) => e.id), de, ate, { base })) ?? [];
  const colunas = [
    { titulo: "Vencimento", tipo: "data" as const, largura: 14 },
    { titulo: "Pagamento", tipo: "data" as const, largura: 14 },
    { titulo: "Competência", largura: 12 },
    { titulo: "Tipo", largura: 10 },
    { titulo: "Descrição", largura: 40 },
    { titulo: "Categoria", largura: 22 },
    { titulo: "Centro de custo", largura: 18 },
    { titulo: "Conta bancária", largura: 20 },
    { titulo: "Nota fiscal", largura: 30 },
    { titulo: "Valor", tipo: "moeda" as const, largura: 14 },
    { titulo: "Situação", largura: 12 },
    { titulo: "Conciliado", largura: 10 },
    { titulo: "Origem", largura: 12 },
  ];
  const planilhas: PlanilhaSaida[] = [resumo("Lançamentos financeiros", [...cabecalho(empresas.length === 1 ? empresas[0].nomeFantasia : "Todas as empresas do acesso", de, ate, usuario), ["Data de referência", base]])];
  for (const e of empresas) {
    const daEmpresa = lista.filter((l) => l.empresaId === e.id);
    if (empresas.length > 1 && daEmpresa.length === 0) continue;
    planilhas.push({
      nome: e.nomeFantasia,
      colunas,
      linhas: daEmpresa.map((l) => [
        l.vencimento,
        l.pagamento,
        l.competencia ? iso(l.competencia).slice(0, 7) : "",
        ROTULO_TIPO_LANCAMENTO[l.tipo],
        l.descricao,
        l.categoria,
        l.centroCusto ?? "",
        l.conta ?? "",
        l.nota ?? "",
        l.tipo === "RECEITA" ? l.valor : -l.valor,
        rotuloSituacao(situacaoLancamento(l.status, l.vencimento, hoje), l.tipo),
        l.conciliado ? "Sim" : "Não",
        l.origem === "EXTRATO" ? "Extrato" : l.origem === "NOTA_FISCAL" ? "Nota fiscal" : l.origem === "NOTA_FORNECEDOR" ? "Contas a pagar" : "Manual",
      ]),
    });
  }
  return planilhas;
}

export async function planilhasNotas(empresas: { id: string; nomeFantasia: string }[], f: FiltroNotas, usuario: string, hoje: Date) {
  const notas = await listarNotas(empresas.map((e) => e.id), f, hoje);
  const colunas = [
    { titulo: "Emissão", tipo: "data" as const, largura: 14 },
    { titulo: "Tipo", largura: 18 },
    { titulo: "Modelo", largura: 8 },
    { titulo: "Número", largura: 12 },
    { titulo: "Série", largura: 6 },
    { titulo: "Chave de acesso", largura: 48 },
    { titulo: "Emitente", largura: 20 },
    { titulo: "Destinatário", largura: 20 },
    { titulo: "Fornecedor / cliente", largura: 34 },
    { titulo: "Vencimento", tipo: "data" as const, largura: 14 },
    { titulo: "Valor total", tipo: "moeda" as const, largura: 14 },
    { titulo: "Lançado", tipo: "moeda" as const, largura: 14 },
    { titulo: "Situação", largura: 10 },
    { titulo: "Situação financeira", largura: 20 },
    { titulo: "Possível duplicidade", largura: 12 },
    { titulo: "Arquivos", largura: 12 },
    { titulo: "Observação", largura: 30 },
  ];
  const planilhas: PlanilhaSaida[] = [resumo("Notas fiscais (controle)", [...cabecalho(empresas.length === 1 ? empresas[0].nomeFantasia : "Todas as empresas do acesso", f.de, f.ate, usuario), ["Notas", notas.length], ["Observação", "Registro de controle. Não há emissão nem consulta à SEFAZ."]])];
  for (const e of empresas) {
    const daEmpresa = notas.filter((n) => n.empresaId === e.id);
    if (empresas.length > 1 && daEmpresa.length === 0) continue;
    planilhas.push({
      nome: e.nomeFantasia,
      colunas,
      linhas: daEmpresa.map((n) => [
        n.emissao,
        ROTULO_TIPO_NOTA[n.tipo],
        n.modelo,
        n.numero,
        n.serie,
        n.chaveAcesso ?? "",
        formatarDocumento(n.cnpjEmitente),
        formatarDocumento(n.cnpjDestinatario),
        n.nomeParte,
        n.vencimento,
        n.valorTotal,
        n.lancado,
        ROTULO_SITUACAO_NOTA[n.situacao],
        ROTULO_FIN_NOTA[n.financeiro],
        n.possivelDuplicada ? "Sim" : "",
        n.arquivos.map((a) => a.tipo).join(", "),
        n.observacao ?? "",
      ]),
    });
  }
  return planilhas;
}

export async function nomesEmpresas(ids: string[]) {
  return db.empresa.findMany({ where: { id: { in: ids } }, select: { id: true, nomeFantasia: true }, orderBy: { nomeFantasia: "asc" } });
}
