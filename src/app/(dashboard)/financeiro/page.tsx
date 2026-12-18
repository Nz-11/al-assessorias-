import type { Metadata } from "next";
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, DatabaseZap, Download, Landmark, Plus, Scale, Sigma, Wallet } from "lucide-react";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { deIso, formatarData, formatarMoeda, hoje, paraIso } from "@/lib/datas";
import { comEmpresa, PARAM_EMPRESA, TODAS } from "@/lib/empresa-param";
import { fimDoMes, inicioDoMes, lerMes, lerPeriodo, mesDeData, mesIso, mesmoMes, rotuloMes, somarMeses } from "@/lib/periodo";
import { um, umDe } from "@/lib/params";
import { cadastrosFinanceiros, estruturaFinanceira, listarLancamentos, pendenciasAnteriores } from "@/lib/dal/financeiro";
import { mesesEntre } from "@/lib/dal/relatorios";
import { fluxoDeCaixa, resumir, ROTULO_TIPO_LANCAMENTO, rotuloSituacao, situacaoLancamento, TOM_SITUACAO_LANCAMENTO } from "@/lib/financeiro";
import { cn } from "@/lib/utils";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { CalendarioFiltro } from "@/components/calendario-filtro";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { NavegacaoMes } from "@/components/navegacao-mes";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormLancamento, type ExtrasFinanceiro } from "./form-lancamento";
import { AcoesLancamento } from "./acoes-lancamento";
import { AvisoEstruturaCompleta, NavegacaoFinanceiro } from "./navegacao";

export const metadata: Metadata = { title: "Financeiro" };

const FILTROS_TIPO = [
  { valor: "", rotulo: "Todos" },
  { valor: "RECEITA", rotulo: "Contas a receber" },
  { valor: "DESPESA", rotulo: "Contas a pagar" },
] as const;
const FILTROS_SITUACAO = [
  { valor: "", rotulo: "Todas" },
  { valor: "PENDENTE", rotulo: "Pendentes" },
  { valor: "VENCIDO", rotulo: "Vencidas" },
  { valor: "PAGO", rotulo: "Pagas/recebidas" },
  { valor: "CANCELADO", rotulo: "Canceladas" },
] as const;
const BASES = ["vencimento", "competencia", "pagamento"] as const;

/** Lê "aaaa-mm-dd" da URL; inválido = vazio. */
function lerDataIso(v: string | string[] | undefined): string {
  const t = um(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return "";
  return paraIso(deIso(t)) === t ? t : "";
}

type Busca = Awaited<PageProps<"/financeiro">["searchParams"]>;
type Cad = Awaited<ReturnType<typeof cadastrosFinanceiros>>;
type Estrutura = { lancamentos: boolean; completa: boolean };

export default async function Pagina({ searchParams }: PageProps<"/financeiro">) {
  // Cliente: só consulta (sem lançar, editar, pagar ou exportar) e só as empresas dele.
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const equipe = eEquipe(usuario);
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const estrutura = await estruturaFinanceira();
  const dataHoje = hoje();
  const atual = mesDeData(dataHoje);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const aba = um(sp.aba) === "fluxo" ? "fluxo" : "lancamentos";
  const cad = await cadastrosFinanceiros(escopo.empresaIds);
  const extras: ExtrasFinanceiro = estrutura.completa
    ? {
        contas: cad.contas.map((c) => ({ id: c.id, nome: c.nome, empresaId: c.empresaId, ativa: c.ativa })),
        centros: cad.centros.map((c) => ({ id: c.id, nome: c.nome, empresaId: c.empresaId, ativo: c.ativo })),
        categorias: cad.categorias.map((c) => ({ tipo: c.tipo, nome: c.nome, empresaId: c.empresaId, ativa: c.ativa })),
      }
    : null;

  return (
    <>
      <CabecalhoPagina titulo="Financeiro" descricao={equipe ? nomeDoEscopo(escopo) : `${nomeDoEscopo(escopo)} · consulta`} />
      {equipe && <NavegacaoFinanceiro ativa="gestao" empresa={selecionada} />}
      {equipe && !estrutura.lancamentos && (
        <div className="mb-6 flex gap-3 rounded-xl border border-atencao/30 bg-atencao-bg px-4 py-3 text-sm">
          <DatabaseZap className="mt-0.5 size-4 shrink-0 text-atencao" />
          <p className="text-muted-foreground">
            A tabela de lançamentos ainda não existe neste banco (migration <code className="text-xs">20261124000000_lancamento_financeiro</code>). Nenhum lançamento pode
            ser registrado até a aplicação.
          </p>
        </div>
      )}
      {equipe && estrutura.lancamentos && !estrutura.completa && <AvisoEstruturaCompleta area="A parte de contas bancárias, competência, centros de custo, conciliação e notas fiscais" />}

      <div className="mb-4">
        <Segmentos
          rotulo="Visão"
          ativo={aba}
          link={(v) => comEmpresa("/financeiro", selecionada, { aba: v === "lancamentos" ? undefined : v })}
          opcoes={[
            { valor: "lancamentos", rotulo: "Contas a pagar e a receber" },
            { valor: "fluxo", rotulo: "Fluxo de caixa" },
          ]}
        />
      </div>

      {aba === "lancamentos" ? (
        <Lancamentos sp={sp} escopo={escopo} estrutura={estrutura} extras={extras} cad={cad} dataHoje={dataHoje} atual={atual} selecionada={selecionada} equipe={equipe} />
      ) : (
        <Fluxo sp={sp} empresaIds={escopo.empresaIds} estrutura={estrutura} cad={cad} dataHoje={dataHoje} atual={atual} selecionada={selecionada} />
      )}
    </>
  );
}

async function Lancamentos({
  sp,
  escopo,
  estrutura,
  extras,
  cad,
  dataHoje,
  atual,
  selecionada,
  equipe,
}: {
  sp: Busca;
  escopo: Awaited<ReturnType<typeof resolverEscopo>>;
  estrutura: Estrutura;
  extras: ExtrasFinanceiro;
  equipe: boolean;
  cad: Cad;
  dataHoje: Date;
  atual: { ano: number; mes: number };
  selecionada: string | null;
}) {
  const mes = lerMes(sp.mes, atual);
  const tipo = umDe(sp.tipo, ["RECEITA", "DESPESA"] as const);
  const situacao = umDe(sp.situacao, ["PENDENTE", "VENCIDO", "PAGO", "CANCELADO"] as const);
  const base = estrutura.completa ? umDe(sp.base, BASES, "vencimento") || "vencimento" : umDe(sp.base, ["vencimento", "pagamento"] as const, "vencimento") || "vencimento";
  const contaId = cad.contas.some((c) => c.id === um(sp.conta)) ? um(sp.conta) : "";
  const centroId = cad.centros.some((c) => c.id === um(sp.centro)) ? um(sp.centro) : "";
  const empresasForm = escopo.empresas.map((e) => ({ id: e.id, nome: e.nomeFantasia }));
  const semEmpresas = escopo.empresas.length === 0;

  // Filtro por dia/período (?de=&ate=), escolhido no calendário; substitui o mês quando presente
  let deStr = lerDataIso(sp.de);
  let ateStr = lerDataIso(sp.ate);
  if (deStr && ateStr && deStr > ateStr) [deStr, ateStr] = [ateStr, deStr];
  const periodoAtivo = !!(deStr || ateStr);
  const inicio = deStr ? deIso(deStr) : periodoAtivo ? new Date(Date.UTC(1900, 0, 1)) : inicioDoMes(mes);
  const fim = ateStr ? deIso(ateStr) : periodoAtivo ? new Date(Date.UTC(2999, 11, 31)) : fimDoMes(mes);
  const rotuloPeriodo = !periodoAtivo
    ? rotuloMes(mes).toLowerCase()
    : deStr && deStr === ateStr
      ? `em ${formatarData(inicio)}`
      : deStr && ateStr
        ? `de ${formatarData(inicio)} a ${formatarData(fim)}`
        : deStr
          ? `a partir de ${formatarData(inicio)}`
          : `até ${formatarData(fim)}`;
  const [lancamentos, anteriores] = await Promise.all([
    listarLancamentos(escopo.empresaIds, inicio, fim, { base, contaBancariaId: contaId || undefined, centroCustoId: centroId || undefined }),
    pendenciasAnteriores(escopo.empresaIds, inicio),
  ]);
  const pendente = lancamentos === null;
  const lista = lancamentos ?? [];
  const resumo = resumir(lista, dataHoje);
  const hojeIso = paraIso(dataHoje);
  const padraoVencimento = periodoAtivo ? deStr || hojeIso : mesmoMes(mes, atual) ? hojeIso : paraIso(inicio);
  const extrasLink = { de: deStr || undefined, ate: ateStr || undefined, tipo: tipo || undefined, situacao: situacao || undefined, base: base === "vencimento" ? undefined : base, conta: contaId || undefined, centro: centroId || undefined };
  const linkFiltro = (mudanca: Record<string, string>) =>
    comEmpresa("/financeiro", selecionada, {
      mes: periodoAtivo || mesmoMes(mes, atual) ? undefined : mesIso(mes),
      ...extrasLink,
      ...Object.fromEntries(Object.entries(mudanca).map(([k, v]) => [k, v || undefined])),
    });
  const filtrados = lista
    .map((l) => ({ ...l, situacao: situacaoLancamento(l.status, l.vencimento, dataHoje) }))
    .filter((l) => (!tipo || l.tipo === tipo) && (!situacao || l.situacao === situacao));
  // Soma dos lançamentos listados (cancelados ficam fora, salvo no filtro "Canceladas")
  const somaveis = situacao === "CANCELADO" ? filtrados : filtrados.filter((l) => l.situacao !== "CANCELADO");
  const somar = (l: typeof somaveis) => l.reduce((s, x) => s + Number(x.valor), 0);
  const totReceitas = somar(somaveis.filter((l) => l.tipo === "RECEITA"));
  const totDespesas = somar(somaveis.filter((l) => l.tipo === "DESPESA"));
  const totPago = somar(somaveis.filter((l) => l.situacao === "PAGO"));
  const totPendente = somar(somaveis.filter((l) => l.situacao === "PENDENTE"));
  const totVencido = somar(somaveis.filter((l) => l.situacao === "VENCIDO"));
  const totalGeral = tipo === "RECEITA" ? totReceitas : tipo === "DESPESA" ? totDespesas : totReceitas - totDespesas;
  const rotuloTotal = tipo === "DESPESA" ? "Total a pagar" : tipo === "RECEITA" ? "Total a receber" : "Saldo (receitas − despesas)";
  const exportar = `/api/financeiro/exportar?${new URLSearchParams({ tipo: "lancamentos", ...(selecionada ? { [PARAM_EMPRESA]: selecionada } : {}), de: paraIso(inicio), ate: paraIso(fim), base })}`;
  const rotuloBase = { vencimento: "vencimento", competencia: "competência", pagamento: "pagamento" }[base];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {periodoAtivo ? (
            <span className="px-1 text-sm font-medium">Período: {rotuloPeriodo}</span>
          ) : (
            <NavegacaoMes caminho="/financeiro" empresa={selecionada} mes={mes} atual={atual} extras={{ ...extrasLink, de: undefined, ate: undefined }} />
          )}
          <CalendarioFiltro key={`${deStr}|${ateStr}`} de={deStr} ate={ateStr} hojeIso={hojeIso} limpar={["mes"]} rotuloAria={`Filtrar por data de ${rotuloBase}`} />
          {periodoAtivo && (
            <Button variant="ghost" size="sm" asChild>
              <a href={linkFiltro({ de: "", ate: "" })}>Voltar ao mês</a>
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {equipe && !pendente && (
            <Button variant="outline" asChild>
              <a href={exportar} download>
                <Download /> Exportar Excel
              </a>
            </Button>
          )}
          {!equipe ? null : pendente || semEmpresas ? (
            <Button disabled title={semEmpresas ? "Nenhuma empresa no seu acesso" : "Aguardando a migration do módulo financeiro"}>
              <Plus /> Novo lançamento
            </Button>
          ) : (
            <FormLancamento key={`${selecionada}-${mesIso(mes)}`} empresas={empresasForm} empresaPadrao={escopo.empresaId} hojeIso={padraoVencimento} extras={extras} />
          )}
        </div>
      </div>

      {!pendente && anteriores && anteriores.quantidade > 0 && !(periodoAtivo && !deStr) && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-critico/30 bg-critico-bg px-4 py-3 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-critico" />
          <p>
            <span className="font-medium">
              {anteriores.quantidade} {anteriores.quantidade === 1 ? "lançamento pendente" : "lançamentos pendentes"} com vencimento antes de {periodoAtivo ? formatarData(inicio) : rotuloMes(mes).toLowerCase()}
            </span>
            <span className="text-muted-foreground"> · {formatarMoeda(anteriores.valor)} em aberto</span>
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Recebido" icone={ArrowUpCircle} tom="ok" valor={pendente ? null : formatarMoeda(resumo.receitasPagas)} detalhe={pendente ? "Sem dados" : `A receber: ${formatarMoeda(resumo.aReceber)}`} />
        <Indicador titulo="Pago" icone={ArrowDownCircle} tom="critico" valor={pendente ? null : formatarMoeda(resumo.despesasPagas)} detalhe={pendente ? "Sem dados" : `A pagar: ${formatarMoeda(resumo.aPagar)}`} />
        <Indicador titulo="Saldo realizado" icone={Scale} valor={pendente ? null : formatarMoeda(resumo.saldoRealizado)} detalhe={pendente ? "Sem dados" : `Previsto: ${formatarMoeda(resumo.saldoPrevisto)}`} />
        <Indicador
          titulo="Vencidos"
          icone={AlertTriangle}
          tom={resumo.vencidos.quantidade ? "critico" : undefined}
          valor={pendente ? null : formatarMoeda(resumo.vencidos.valor)}
          detalhe={pendente ? "Sem dados" : resumo.vencidos.quantidade === 0 ? "Nenhum lançamento vencido" : `${resumo.vencidos.quantidade} em atraso`}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="order-2 gap-0 py-0 xl:order-1">
          <CardHeader className="flex flex-col gap-3 border-b py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Lançamentos por {rotuloBase}</CardTitle>
              <Segmentos
                rotulo="Data de referência"
                ativo={base}
                link={(v) => linkFiltro({ base: v === "vencimento" ? "" : v })}
                opcoes={[{ valor: "vencimento", rotulo: "Vencimento" }, ...(estrutura.completa ? [{ valor: "competencia", rotulo: "Competência" }] : []), { valor: "pagamento", rotulo: "Pagamento" }]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Segmentos opcoes={FILTROS_TIPO} ativo={tipo} link={(v) => linkFiltro({ tipo: v })} rotulo="Natureza" />
              <Segmentos opcoes={FILTROS_SITUACAO} ativo={situacao} link={(v) => linkFiltro({ situacao: v })} rotulo="Situação" />
              {cad.contas.length > 0 && <FiltroSelect parametro="conta" rotulo="Conta bancária" rotuloTodos="Todas as contas" className="w-48" opcoes={cad.contas.map((c) => ({ valor: c.id, rotulo: c.nome }))} />}
              {cad.centros.length > 0 && <FiltroSelect parametro="centro" rotulo="Centro de custo" rotuloTodos="Todos os centros" className="w-48" opcoes={cad.centros.map((c) => ({ valor: c.id, rotulo: c.nome }))} />}
            </div>
          </CardHeader>

          {filtrados.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-muted/40 px-4 py-3 text-sm">
              <span className="flex items-center gap-2 font-medium">
                <Sigma className="size-4 text-muted-foreground" />
                {rotuloTotal} {periodoAtivo ? rotuloPeriodo : `em ${rotuloPeriodo}`}:
                <span className={cn("text-base font-semibold tabular-nums", tipo === "DESPESA" && "text-critico", tipo === "RECEITA" && "text-ok")}>{formatarMoeda(totalGeral)}</span>
              </span>
              <span className="text-muted-foreground">
                {somaveis.length} {somaveis.length === 1 ? "lançamento" : "lançamentos"}
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {!tipo && (
                  <>
                    <span>
                      Receitas: <span className="font-medium text-ok tabular-nums">{formatarMoeda(totReceitas)}</span>
                    </span>
                    <span>
                      Despesas: <span className="font-medium text-critico tabular-nums">{formatarMoeda(totDespesas)}</span>
                    </span>
                  </>
                )}
                {tipo && situacao !== "CANCELADO" && (
                  <>
                    <span>
                      {tipo === "RECEITA" ? "Recebido" : "Pago"}: <span className="font-medium tabular-nums text-foreground">{formatarMoeda(totPago)}</span>
                    </span>
                    <span>
                      Pendente: <span className="font-medium tabular-nums text-foreground">{formatarMoeda(totPendente)}</span>
                    </span>
                    <span>
                      Vencido: <span className="font-medium text-critico tabular-nums">{formatarMoeda(totVencido)}</span>
                    </span>
                  </>
                )}
              </span>
            </div>
          )}

          {filtrados.length === 0 ? (
            <EstadoVazio
              icone={Wallet}
              titulo={pendente ? "Nenhum lançamento disponível" : lista.length === 0 ? `Nenhum lançamento ${periodoAtivo ? rotuloPeriodo : `em ${rotuloPeriodo}`}` : "Nenhum lançamento com esses filtros"}
              descricao={
                pendente
                  ? "Os lançamentos aparecerão depois que a estrutura do banco for aplicada."
                  : semEmpresas
                    ? "Nenhuma empresa vinculada ao seu usuário."
                    : lista.length === 0
                      ? equipe
                        ? "Registre contas a pagar e a receber pelo botão Novo lançamento."
                        : "Os lançamentos registrados pela AL Assessorias aparecem aqui."
                      : "Ajuste os filtros."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Vencimento</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="hidden sm:table-cell">Situação</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.map((l) => (
                  <TableRow key={l.id} className={l.situacao === "CANCELADO" ? "opacity-60" : undefined}>
                    <TableCell className="tabular pl-4 align-top text-sm">
                      {formatarData(l.vencimento)}
                      {l.pagamento && (
                        <span className="block text-xs text-muted-foreground">
                          {l.tipo === "RECEITA" ? "recebido" : "pago"} {formatarData(l.pagamento)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-80 align-top whitespace-normal">
                      <div className="font-medium">{l.descricao}</div>
                      <div className="text-xs text-muted-foreground">
                        {ROTULO_TIPO_LANCAMENTO[l.tipo]} · {l.categoria}
                        {l.centroCusto && ` · ${l.centroCusto}`}
                        {l.conta && ` · ${l.conta}`}
                        {l.competencia && ` · comp. ${paraIso(l.competencia).slice(5, 7)}/${paraIso(l.competencia).slice(0, 4)}`}
                        {escopo.todas && ` · ${l.empresa.nomeFantasia}`}
                      </div>
                      {(l.nota || l.conciliado || l.origem === "EXTRATO" || l.origem === "NOTA_FORNECEDOR") && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {l.nota && <StatusBadge tom="info">{l.nota}</StatusBadge>}
                          {l.conciliado && <StatusBadge tom="ok">Conciliado</StatusBadge>}
                          {l.origem === "EXTRATO" && <StatusBadge tom="neutro">Criado do extrato</StatusBadge>}
                          {l.origem === "NOTA_FORNECEDOR" && <StatusBadge tom="neutro">Contas a pagar (visível ao cliente)</StatusBadge>}
                        </div>
                      )}
                      <div className="mt-1 sm:hidden">
                        <StatusBadge tom={TOM_SITUACAO_LANCAMENTO[l.situacao]}>{rotuloSituacao(l.situacao, l.tipo)}</StatusBadge>
                      </div>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "tabular text-right align-top font-medium",
                        l.situacao !== "CANCELADO" && (l.tipo === "RECEITA" ? "text-ok" : "text-critico"),
                        l.situacao === "CANCELADO" && "line-through",
                      )}
                    >
                      {l.tipo === "RECEITA" ? "+" : "−"} {formatarMoeda(l.valor)}
                    </TableCell>
                    <TableCell className="hidden align-top sm:table-cell">
                      <StatusBadge tom={TOM_SITUACAO_LANCAMENTO[l.situacao]}>{rotuloSituacao(l.situacao, l.tipo)}</StatusBadge>
                    </TableCell>
                    <TableCell className="align-top">
                      {equipe && <AcoesLancamento
                        empresas={empresasForm}
                        hojeIso={hojeIso}
                        extras={extras}
                        conciliado={!!l.conciliado}
                        lancamento={{
                          id: l.id,
                          status: l.status,
                          empresaId: l.empresaId,
                          tipo: l.tipo,
                          descricao: l.descricao,
                          categoria: l.categoria,
                          valor: l.valor.toFixed(2).replace(".", ","),
                          vencimento: paraIso(l.vencimento),
                          pago: l.status === "PAGO",
                          pagamento: paraIso(l.pagamento),
                          observacao: l.observacao ?? "",
                          competencia: l.competencia ? paraIso(l.competencia).slice(0, 7) : "",
                          contaBancariaId: l.contaBancariaId ?? "",
                          centroCustoId: l.centroCustoId ?? "",
                        }}
                      />}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        <Card className="order-1 xl:order-2">
          <CardHeader>
            <CardTitle className="text-base">Resumo por categoria</CardTitle>
          </CardHeader>
          <CardContent>
            {resumo.porCategoria.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem movimentação no período.</p>
            ) : (
              <div className="space-y-5">
                {(["RECEITA", "DESPESA"] as const).map((t) => {
                  const itens = resumo.porCategoria.filter((c) => c.tipo === t);
                  if (itens.length === 0) return null;
                  return (
                    <section key={t} className="space-y-3">
                      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t === "RECEITA" ? "Receitas" : "Despesas"}</h3>
                      <ul className="space-y-3">
                        {itens.map((c) => {
                          const pct = c.previsto > 0 ? Math.round((c.realizado / c.previsto) * 100) : 0;
                          return (
                            <li key={c.categoria} className="space-y-1.5 text-sm">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="truncate">{c.categoria}</span>
                                <span className="tabular font-medium">{formatarMoeda(c.previsto)}</span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${c.categoria}: ${pct}%`}>
                                <div className={cn("h-full rounded-full", t === "RECEITA" ? "bg-ok" : "bg-critico")} style={{ width: `${pct}%` }} />
                              </div>
                              <p className="tabular text-xs text-muted-foreground">
                                {formatarMoeda(c.realizado)} {t === "RECEITA" ? "recebido" : "pago"} ({pct}%)
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

async function Fluxo({
  sp,
  empresaIds,
  estrutura,
  cad,
  dataHoje,
  atual,
  selecionada,
}: {
  sp: Busca;
  empresaIds: string[];
  estrutura: Estrutura;
  cad: Cad;
  dataHoje: Date;
  atual: { ano: number; mes: number };
  selecionada: string | null;
}) {
  const periodo = sp.de || sp.ate ? lerPeriodo(sp.de, sp.ate, atual) : { de: somarMeses(atual, -5), ate: somarMeses(atual, 2) };
  const meses = mesesEntre(periodo.de, periodo.ate);
  const inicio = inicioDoMes(meses[0]);
  const fim = fimDoMes(meses[meses.length - 1]);
  const vazio = !estrutura.lancamentos || empresaIds.length === 0;

  const lancs = vazio
    ? []
    : await db.lancamentoFinanceiro.findMany({
        where: { empresaId: { in: empresaIds }, status: { not: "CANCELADO" }, OR: [{ pagamento: { gte: inicio, lte: fim } }, { status: "PENDENTE", vencimento: { lte: fim } }] },
        select: { tipo: true, status: true, valor: true, vencimento: true, pagamento: true },
      });
  const anteriores = vazio
    ? []
    : await db.lancamentoFinanceiro.groupBy({ by: ["tipo"], where: { empresaId: { in: empresaIds }, status: "PAGO", pagamento: { lt: inicio } }, _sum: { valor: true } });
  const porConta =
    vazio || !estrutura.completa
      ? []
      : await db.lancamentoFinanceiro.groupBy({ by: ["contaBancariaId", "tipo"], where: { empresaId: { in: empresaIds }, status: "PAGO", contaBancariaId: { not: null } }, _sum: { valor: true } });

  const soma = (t: string) => Number(anteriores.find((a) => a.tipo === t)?._sum.valor ?? 0);
  const saldoAnterior = soma("RECEITA") - soma("DESPESA");
  const linhas = fluxoDeCaixa(
    lancs.map((l) => ({ ...l, valor: Number(l.valor) })),
    meses.map(mesIso),
    saldoAnterior,
  );
  const totalE = linhas.reduce((s, l) => s + l.entradas, 0);
  const totalS = linhas.reduce((s, l) => s + l.saidas, 0);
  const rotuloDe = (iso: string) => rotuloMes({ ano: Number(iso.slice(0, 4)), mes: Number(iso.slice(5, 7)) });
  const mesAtual = mesIso(mesDeData(dataHoje));

  return (
    <>
      <form method="get" action="/financeiro" className="mb-4 flex flex-wrap items-end gap-2">
        {selecionada && <input type="hidden" name={PARAM_EMPRESA} value={selecionada} />}
        <input type="hidden" name="aba" value="fluxo" />
        <div className="grid gap-1">
          <Label htmlFor="fluxo-de" className="text-xs">
            De
          </Label>
          <Input id="fluxo-de" type="month" name="de" defaultValue={mesIso(meses[0])} className="w-40" />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="fluxo-ate" className="text-xs">
            Até
          </Label>
          <Input id="fluxo-ate" type="month" name="ate" defaultValue={mesIso(meses[meses.length - 1])} className="w-40" />
        </div>
        <Button type="submit" variant="secondary">
          Aplicar
        </Button>
      </form>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Saldo antes do período" icone={Scale} valor={vazio ? null : formatarMoeda(saldoAnterior)} detalhe="Resultado realizado acumulado" />
        <Indicador titulo="Entradas realizadas" icone={ArrowUpCircle} tom="ok" valor={vazio ? null : formatarMoeda(totalE)} detalhe="Recebidas no período" />
        <Indicador titulo="Saídas realizadas" icone={ArrowDownCircle} tom="critico" valor={vazio ? null : formatarMoeda(totalS)} detalhe="Pagas no período" />
        <Indicador titulo="Saldo projetado" icone={Wallet} valor={vazio ? null : formatarMoeda(linhas.at(-1)?.acumuladoPrevisto ?? saldoAnterior)} detalhe="Incluindo os pendentes até o fim do período" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Fluxo de caixa mensal</CardTitle>
            <p className="text-xs text-muted-foreground">Realizado pela data de pagamento; previsto pelos pendentes no vencimento (pendentes já vencidos entram no primeiro mês). Cancelados não entram.</p>
          </CardHeader>
          {vazio ? (
            <EstadoVazio icone={Wallet} titulo="Sem dados de lançamentos" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Mês</TableHead>
                  <TableHead className="text-right">Entradas</TableHead>
                  <TableHead className="text-right">Saídas</TableHead>
                  <TableHead className="text-right">Saldo do mês</TableHead>
                  <TableHead className="text-right">Acumulado</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">A receber / a pagar</TableHead>
                  <TableHead className="hidden pr-4 text-right lg:table-cell">Projetado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((l) => (
                  <TableRow key={l.mes} className={l.mes === mesAtual ? "bg-muted/40" : undefined}>
                    <TableCell className="pl-4 text-sm">{rotuloDe(l.mes)}</TableCell>
                    <TableCell className="tabular text-right text-sm text-ok">{formatarMoeda(l.entradas)}</TableCell>
                    <TableCell className="tabular text-right text-sm text-critico">{formatarMoeda(l.saidas)}</TableCell>
                    <TableCell className={cn("tabular text-right text-sm font-medium", l.saldo < 0 && "text-critico")}>{formatarMoeda(l.saldo)}</TableCell>
                    <TableCell className={cn("tabular text-right text-sm", l.acumulado < 0 && "text-critico")}>{formatarMoeda(l.acumulado)}</TableCell>
                    <TableCell className="tabular hidden text-right text-xs text-muted-foreground lg:table-cell">
                      +{formatarMoeda(l.entradasPrevistas)} / −{formatarMoeda(l.saidasPrevistas)}
                    </TableCell>
                    <TableCell className={cn("tabular hidden pr-4 text-right text-sm lg:table-cell", l.acumuladoPrevisto < 0 && "text-critico")}>{formatarMoeda(l.acumuladoPrevisto)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Saldo por conta bancária</CardTitle>
            <Landmark className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {!estrutura.completa ? (
              <p className="text-sm text-muted-foreground">Disponível após a migration de contas bancárias.</p>
            ) : cad.contas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma conta cadastrada. Cadastre em “Contas e cadastros”.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {cad.contas.map((c) => {
                  const mov = (t: string) => Number(porConta.find((p) => p.contaBancariaId === c.id && p.tipo === t)?._sum.valor ?? 0);
                  const saldo = Number(c.saldoInicial) + mov("RECEITA") - mov("DESPESA");
                  return (
                    <li key={c.id} className={cn("flex items-baseline justify-between gap-2", !c.ativa && "opacity-60")}>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{c.nome}</span>
                        <span className="text-xs text-muted-foreground">
                          {c.banco} · saldo inicial {formatarMoeda(c.saldoInicial)}
                          {c.dataSaldoInicial && ` em ${formatarData(c.dataSaldoInicial)}`}
                        </span>
                      </span>
                      <span className={cn("tabular font-medium", saldo < 0 && "text-critico")}>{formatarMoeda(saldo)}</span>
                    </li>
                  );
                })}
                <li className="pt-1 text-xs text-muted-foreground">Saldo inicial + lançamentos pagos/recebidos vinculados à conta.</li>
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
