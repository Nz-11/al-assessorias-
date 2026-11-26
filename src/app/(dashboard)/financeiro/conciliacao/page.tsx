import type { Metadata } from "next";
import { Ban, CheckCheck, CircleHelp, Download, FileSpreadsheet, GitCompareArrows, Landmark, SearchX, Undo2 } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarDataHora, formatarMoeda, hoje, paraIso } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { fimDoMes, inicioDoMes, lerMes, mesDeData, mesIso, mesmoMes } from "@/lib/periodo";
import { um, umDe } from "@/lib/params";
import { categoriasDisponiveis } from "@/lib/financeiro";
import { DESCRICAO_CRITERIOS, ROTULO_CLASSE, TOM_CLASSE } from "@/lib/conciliacao";
import { cadastrosFinanceiros, estruturaFinanceira } from "@/lib/dal/financeiro";
import { dadosConciliacao } from "@/lib/dal/conciliacao";
import { cn } from "@/lib/utils";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { NavegacaoMes } from "@/components/navegacao-mes";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AvisoEstruturaCompleta, NavegacaoFinanceiro } from "../navegacao";
import { desfazerConciliacao, ignorarMovimentacao } from "./actions";
import { ConciliarMov, ConfirmarSugestoes, CriarLancamentoMov, ReativarMov, type LancCliente } from "./componentes";
import { ImportarExtrato } from "./importar";

export const metadata: Metadata = { title: "Financeiro · Conciliação bancária" };

const FILTROS = ["", "pendentes", "CONCILIADA", "divergencias", "SEM_LANCAMENTO", "IGNORADA"] as const;

export default async function Pagina({ searchParams }: PageProps<"/financeiro/conciliacao">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const { completa } = await estruturaFinanceira();
  const cad = await cadastrosFinanceiros(escopo.empresaIds);
  const contas = cad.contas.filter((c) => c.ativa);
  const contaId = contas.some((c) => c.id === um(sp.conta)) ? um(sp.conta) : contas.length === 1 ? contas[0].id : "";
  const atual = mesDeData(hoje());
  const mes = lerMes(sp.mes, atual);
  const de = inicioDoMes(mes);
  const ate = fimDoMes(mes);
  const filtro = umDe(sp.filtro, FILTROS);
  const nomeEmpresa = (id: string) => escopo.empresas.find((e) => e.id === id)?.nomeFantasia ?? "";

  const cabecalho = (
    <>
      <CabecalhoPagina titulo="Financeiro" descricao={nomeDoEscopo(escopo)} />
      <NavegacaoFinanceiro ativa="conciliacao" empresa={selecionada} />
    </>
  );
  if (!completa) {
    return (
      <>
        {cabecalho}
        <AvisoEstruturaCompleta area="A conciliação bancária (importação de extratos, classificação e exportação)" />
        <Criterios />
      </>
    );
  }

  const d = contaId ? await dadosConciliacao(contaId, de, ate) : null;
  const historico = contaId
    ? await db.conciliacao.findMany({
        where: { movimentacao: { contaBancariaId: contaId, data: { gte: de, lte: ate } } },
        orderBy: { criadoEm: "desc" },
        take: 50,
        include: { usuario: { select: { nome: true } }, desfeitaPor: { select: { nome: true } }, lancamento: { select: { descricao: true } }, movimentacao: { select: { descricao: true, data: true, valor: true } } },
      })
    : [];

  const extrasLink = { conta: contaId || undefined, filtro: filtro || undefined };
  const link = (v: string) => comEmpresa("/financeiro/conciliacao", selecionada, { conta: contaId || undefined, mes: mesmoMes(mes, atual) ? undefined : mesIso(mes), filtro: v || undefined });
  const linhas = (d?.linhas ?? []).filter((l) => {
    if (filtro === "pendentes") return l.classe === "SUGESTAO" || l.classe === "AMBIGUA";
    if (filtro === "divergencias") return l.classe === "DIVERGENCIA_DATA" || l.classe === "DIVERGENCIA_VALOR" || l.classe === "CONCILIADA_DIFERENCA";
    if (filtro === "CONCILIADA") return l.classe === "CONCILIADA" || l.classe === "CONCILIADA_DIFERENCA";
    return !filtro || l.classe === filtro;
  });
  const candidatosCliente: LancCliente[] = (d?.candidatos ?? []).map((l) => ({ id: l.id, descricao: l.descricao, tipo: l.tipo, valor: l.valor, status: l.status, dataRef: paraIso(l.dataRef), contaBancariaId: l.contaBancariaId }));
  const sugestoes = (d?.linhas ?? [])
    .filter((l) => l.classe === "SUGESTAO")
    .map((l) => ({ mov: { id: l.id, data: paraIso(l.data), descricao: l.descricao, valor: l.valor }, lanc: candidatosCliente.find((c) => c.id === l.candidatos[0].lancamentoId)!, criterio: l.candidatos[0].criterio }))
    .filter((s) => s.lanc);
  const proprias = d ? cad.categorias.filter((c) => c.empresaId === d.conta.empresaId) : [];
  const centros = d ? cad.centros.filter((c) => c.empresaId === d.conta.empresaId && c.ativo).map((c) => ({ id: c.id, nome: c.nome })) : [];
  const exportar = (tipo: string) => `/api/financeiro/exportar?${new URLSearchParams({ tipo, conta: contaId, de: paraIso(de), ate: paraIso(ate) })}`;
  const r = d?.resumo;

  return (
    <>
      {cabecalho}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {contas.length > 0 && (
            <FiltroSelect parametro="conta" rotulo="Conta bancária" rotuloTodos="Selecione a conta" className="w-64" opcoes={contas.map((c) => ({ valor: c.id, rotulo: escopo.todas ? `${c.nome} · ${nomeEmpresa(c.empresaId)}` : c.nome }))} />
          )}
          <NavegacaoMes caminho="/financeiro/conciliacao" empresa={selecionada} mes={mes} atual={atual} extras={extrasLink} />
        </div>
        {d && (
          <div className="flex flex-wrap gap-2">
            <ConfirmarSugestoes key={`${contaId}-${mesIso(mes)}-${sugestoes.length}`} contaId={contaId} sugestoes={sugestoes} />
            <ImportarExtrato key={`${contaId}-${mesIso(mes)}`} contaId={contaId} contaNome={d.conta.nome} deIso={paraIso(de)} ateIso={paraIso(ate)} />
          </div>
        )}
      </div>

      {!d ? (
        <Card>
          <EstadoVazio
            icone={Landmark}
            titulo={contas.length === 0 ? "Nenhuma conta bancária ativa" : "Selecione a conta bancária"}
            descricao={contas.length === 0 ? "Cadastre a conta em “Contas e cadastros” para importar extratos." : "A conciliação é feita conta a conta, mês a mês."}
          />
        </Card>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Indicador titulo="Conciliadas" icone={CheckCheck} tom="ok" valor={r!.CONCILIADA + r!.CONCILIADA_DIFERENCA} detalhe={r!.CONCILIADA_DIFERENCA ? `${r!.CONCILIADA_DIFERENCA} com diferença aceita` : "Sem diferenças"} />
            <Indicador titulo="Pendentes" icone={CircleHelp} tom={r!.SUGESTAO + r!.AMBIGUA ? "info" : undefined} valor={r!.SUGESTAO + r!.AMBIGUA} detalhe={`${r!.SUGESTAO} com sugestão única · ${r!.AMBIGUA} ambíguas`} />
            <Indicador titulo="Divergências" icone={GitCompareArrows} tom={r!.DIVERGENCIA_DATA + r!.DIVERGENCIA_VALOR ? "atencao" : undefined} valor={r!.DIVERGENCIA_DATA + r!.DIVERGENCIA_VALOR} detalhe={`${r!.DIVERGENCIA_DATA} de data · ${r!.DIVERGENCIA_VALOR} de valor`} />
            <Indicador titulo="Sem lançamento" icone={SearchX} tom={r!.SEM_LANCAMENTO ? "critico" : undefined} valor={r!.SEM_LANCAMENTO} detalhe="No extrato, sem correspondente" />
            <Indicador titulo="Sem movimentação" icone={Ban} tom={r!.SEM_MOVIMENTACAO ? "critico" : undefined} valor={r!.SEM_MOVIMENTACAO} detalhe="Pagos na conta, fora do extrato" />
          </div>

          <Card className="mb-6 gap-0 py-0">
            <CardHeader className="flex flex-col gap-3 border-b py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-base">Movimentações do extrato</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {d.conta.nome} · {d.conta.banco} · créditos {formatarMoeda(d.totais.creditos)} · débitos {formatarMoeda(d.totais.debitos)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmentos
                  rotulo="Classificação"
                  ativo={filtro}
                  link={link}
                  opcoes={[
                    { valor: "", rotulo: "Todas", contagem: d.linhas.length },
                    { valor: "pendentes", rotulo: "Pendentes", contagem: r!.SUGESTAO + r!.AMBIGUA },
                    { valor: "divergencias", rotulo: "Divergências", contagem: r!.DIVERGENCIA_DATA + r!.DIVERGENCIA_VALOR + r!.CONCILIADA_DIFERENCA },
                    { valor: "SEM_LANCAMENTO", rotulo: "Sem lançamento", contagem: r!.SEM_LANCAMENTO },
                    { valor: "CONCILIADA", rotulo: "Conciliadas", contagem: r!.CONCILIADA + r!.CONCILIADA_DIFERENCA },
                    { valor: "IGNORADA", rotulo: "Ignoradas", contagem: r!.IGNORADA },
                  ]}
                />
              </div>
            </CardHeader>
            {linhas.length === 0 ? (
              <EstadoVazio
                icone={FileSpreadsheet}
                titulo={d.linhas.length === 0 ? "Nenhuma movimentação importada neste mês" : "Nada nesta classificação"}
                descricao={d.linhas.length === 0 ? "Importe o extrato do banco (.xlsx, .xls ou .csv) para conciliar." : undefined}
              />
            ) : (
              <ul className="divide-y">
                {linhas.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                    <div className="tabular w-20 shrink-0 text-sm">{formatarData(l.data)}</div>
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="text-sm font-medium break-words">{l.descricao}</p>
                      <p className="text-xs text-muted-foreground">
                        {l.documento && `Doc. ${l.documento} · `}
                        {l.arquivo}, linha {l.linhaArquivo}
                      </p>
                      {l.conciliacao && (
                        <p className="mt-1 text-xs">
                          ↔ <span className="font-medium">{l.conciliacao.lancamento.descricao}</span> · {l.conciliacao.criterio} · {l.conciliacao.usuario ?? "—"}, {formatarDataHora(l.conciliacao.criadoEm)}
                        </p>
                      )}
                      {!l.conciliacao && l.candidatos.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {l.candidatos.slice(0, 3).map((c) => (
                            <li key={c.lancamentoId}>
                              Possível: <span className="text-foreground">{c.descricao}</span> ({formatarMoeda(c.valor)}, {formatarData(c.dataRef)}) · {c.criterio}
                            </li>
                          ))}
                        </ul>
                      )}
                      {l.motivoIgnorada && <p className="mt-1 text-xs text-muted-foreground">Ignorada: {l.motivoIgnorada}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className={cn("tabular text-sm font-medium", l.valor < 0 ? "text-critico" : "text-ok")}>{formatarMoeda(l.valor)}</span>
                      <StatusBadge tom={TOM_CLASSE[l.classe]}>{ROTULO_CLASSE[l.classe]}</StatusBadge>
                      <div className="flex flex-wrap justify-end gap-1">
                        {l.status === "PENDENTE" && (
                          <>
                            <ConciliarMov mov={{ id: l.id, data: paraIso(l.data), descricao: l.descricao, valor: l.valor }} candidatos={candidatosCliente} sugeridos={l.candidatos.map((c) => c.lancamentoId)} />
                            <CriarLancamentoMov
                              mov={{ id: l.id, data: paraIso(l.data), descricao: l.descricao, valor: l.valor }}
                              categorias={categoriasDisponiveis(l.valor > 0 ? "RECEITA" : "DESPESA", proprias)}
                              centros={centros}
                            />
                            <DialogoConfirmacao
                              gatilho={
                                <Button size="sm" variant="ghost">
                                  <Ban /> Ignorar
                                </Button>
                              }
                              titulo="Ignorar movimentação?"
                              descricao="Use para itens que não geram lançamento (ex.: transferência entre contas da mesma empresa, aplicação/resgate). Pode ser reativada depois."
                              rotuloConfirmar="Ignorar"
                              motivo={{ rotulo: "Motivo" }}
                              executar={async (motivo) => {
                                "use server";
                                return ignorarMovimentacao({ movimentacaoId: l.id, motivo });
                              }}
                            />
                          </>
                        )}
                        {l.status === "IGNORADA" && <ReativarMov id={l.id} />}
                        {l.conciliacao && (
                          <DialogoConfirmacao
                            gatilho={
                              <Button size="sm" variant="ghost">
                                <Undo2 /> Desfazer
                              </Button>
                            }
                            titulo="Desfazer conciliação?"
                            descricao="A conciliação fica no histórico como desfeita. O lançamento não é alterado (se o pagamento foi registrado na conciliação, revise-o no Financeiro)."
                            rotuloConfirmar="Desfazer"
                            destrutivo
                            motivo={{ rotulo: "Motivo" }}
                            executar={async (motivo) => {
                              "use server";
                              return desfazerConciliacao({ conciliacaoId: l.conciliacao!.id, motivo });
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-base">Lançamentos sem movimentação</CardTitle>
                <p className="text-xs text-muted-foreground">Pagos/recebidos nesta conta no mês, sem item correspondente no extrato importado.</p>
              </CardHeader>
              {d.semMovimentacao.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {d.semMovimentacao.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-2">
                      <span>
                        {l.descricao}
                        <span className="block text-xs text-muted-foreground">
                          {formatarData(l.pagamento)} · {l.categoria}
                        </span>
                      </span>
                      <span className={cn("tabular", l.tipo === "RECEITA" ? "text-ok" : "text-critico")}>{formatarMoeda(l.tipo === "RECEITA" ? l.valor : -l.valor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="gap-0 py-0">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-4">
                <CardTitle className="text-base">Exportar (Excel)</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2 py-4">
                {[
                  ["movimentacoes", "Movimentações importadas"],
                  ["conciliacao", "Resultado da conciliação"],
                  ["divergencias", "Divergências e pendências"],
                ].map(([t, rotulo]) => (
                  <Button key={t} variant="outline" size="sm" asChild>
                    <a href={exportar(t)} download>
                      <Download /> {rotulo}
                    </a>
                  </Button>
                ))}
                <p className="w-full text-xs text-muted-foreground">Arquivo por conta e mês, com resumo, empresa, período, data e autor da exportação.</p>
              </CardContent>
            </Card>
          </div>

          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-base">Importações desta conta</CardTitle>
              </CardHeader>
              {d.importacoes.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma importação.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {d.importacoes.map((i) => (
                    <li key={i.id} className="px-4 py-2">
                      <span className="font-medium">{i.arquivoNome}</span> <StatusBadge tom="neutro">{i.formato}</StatusBadge>
                      <span className="block text-xs text-muted-foreground">
                        {formatarDataHora(i.criadoEm)} · {i.usuario?.nome ?? "—"} · período {formatarData(i.periodoInicio)} a {formatarData(i.periodoFim)} · {i.importadas} importadas, {i.duplicadas} repetidas, {i.ignoradas - i.duplicadas} não importadas
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-base">Histórico de conciliações do mês</CardTitle>
              </CardHeader>
              {historico.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma conciliação registrada.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {historico.map((h) => (
                    <li key={h.id} className={cn("px-4 py-2", h.desfeitaEm && "text-muted-foreground")}>
                      {h.movimentacao.descricao} ↔ {h.lancamento.descricao}
                      <span className="block text-xs">
                        {h.tipo === "AUTOMATICA" ? "Sugestão confirmada" : "Manual"} por {h.usuario?.nome ?? "—"} em {formatarDataHora(h.criadoEm)}
                        {h.desfeitaEm && ` · desfeita por ${h.desfeitaPor?.nome ?? "—"} em ${formatarDataHora(h.desfeitaEm)}: ${h.motivoDesfeita}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <Criterios />
        </>
      )}
    </>
  );
}

function Criterios() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Critérios da conciliação</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {DESCRICAO_CRITERIOS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
