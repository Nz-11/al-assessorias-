import type { Metadata } from "next";
import { ArrowLeftRight, Download, FileWarning, MessageSquare, Palmtree, UserMinus, UserPlus, Users } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { hoje } from "@/lib/datas";
import { comEmpresa, PARAM_EMPRESA, TODAS } from "@/lib/empresa-param";
import { lerPeriodo, mesDeData, mesIso, somarMeses } from "@/lib/periodo";
import { gerarRelatorio, MAX_MESES_RELATORIO } from "@/lib/dal/relatorios";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Relatórios" };

export default async function Pagina({ searchParams }: PageProps<"/relatorios">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const atual = mesDeData(hoje());
  const { de, ate } = lerPeriodo(sp.de, sp.ate, atual);

  if (escopo.empresaIds.length === 0) {
    return (
      <>
        <CabecalhoPagina titulo="Relatórios" descricao={nomeDoEscopo(escopo)} />
        <Card>
          <EstadoVazio icone={FileWarning} titulo="Nenhuma empresa vinculada ao seu usuário" />
        </Card>
      </>
    );
  }

  const r = await gerarRelatorio(escopo.empresaIds, de, ate);
  const presets = [
    { valor: "mes", rotulo: "Mês atual", de: atual, ate: atual },
    { valor: "3m", rotulo: "Últimos 3 meses", de: somarMeses(atual, -2), ate: atual },
    { valor: "12m", rotulo: "Últimos 12 meses", de: somarMeses(atual, -11), ate: atual },
    { valor: "ano", rotulo: `Ano de ${atual.ano}`, de: { ano: atual.ano, mes: 1 }, ate: atual },
  ];
  const ativo = presets.find((p) => mesIso(p.de) === r.periodo.de && mesIso(p.ate) === r.periodo.ate)?.valor ?? "";
  const linkPreset = (v: string) => {
    const p = presets.find((x) => x.valor === v)!;
    return comEmpresa("/relatorios", selecionada, { de: mesIso(p.de), ate: mesIso(p.ate) });
  };
  const exportar = `/api/relatorios/exportar?${new URLSearchParams({ ...(selecionada ? { [PARAM_EMPRESA]: selecionada } : {}), de: r.periodo.de, ate: r.periodo.ate })}`;
  const maxSerie = Math.max(1, ...r.pessoal.serie.map((s) => s.headcount));
  const fmt = (n: number | null) => (n === null ? "—" : n.toFixed(1).replace(".", ","));

  return (
    <>
      <CabecalhoPagina
        titulo="Relatórios"
        descricao={`${nomeDoEscopo(escopo)} · ${r.periodo.rotulo}`}
        acoes={
          <Button variant="outline" asChild>
            <a href={exportar} download>
              <Download /> Exportar CSV
            </a>
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <Segmentos rotulo="Período" ativo={ativo} link={linkPreset} opcoes={presets.map((p) => ({ valor: p.valor, rotulo: p.rotulo }))} />
        <form method="get" action="/relatorios" className="flex flex-wrap items-end gap-2">
          {selecionada && <input type="hidden" name={PARAM_EMPRESA} value={selecionada} />}
          <div className="grid gap-1">
            <Label htmlFor="rel-de" className="text-xs">
              De
            </Label>
            <Input id="rel-de" type="month" name="de" defaultValue={r.periodo.de} className="w-40" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rel-ate" className="text-xs">
              Até
            </Label>
            <Input id="rel-ate" type="month" name="ate" defaultValue={r.periodo.ate} className="w-40" />
          </div>
          <Button type="submit" variant="secondary">
            Aplicar
          </Button>
        </form>
        {r.periodo.meses >= MAX_MESES_RELATORIO && <p className="text-xs text-muted-foreground">Limitado a {MAX_MESES_RELATORIO} meses.</p>}
      </div>

      <section className="mb-8 space-y-4">
        <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">Quadro de pessoal</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Indicador titulo="Colaboradores no fim" icone={Users} valor={r.pessoal.fim} detalhe={`No início: ${r.pessoal.inicio}`} />
          <Indicador titulo="Admissões" icone={UserPlus} valor={r.pessoal.admissoes} tom="ok" detalhe="Data de admissão no período" />
          <Indicador titulo="Desligamentos" icone={UserMinus} valor={r.pessoal.desligamentos} tom={r.pessoal.desligamentos ? "atencao" : undefined} detalhe="Data de desligamento no período" />
          <Indicador titulo="Rotatividade" icone={ArrowLeftRight} valor={r.pessoal.rotatividade === null ? null : `${fmt(r.pessoal.rotatividade)}%`} detalhe="(admissões + desligamentos) ÷ 2 ÷ quadro médio" />
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-3">
              <CardTitle className="text-sm">Evolução mensal</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Mês</TableHead>
                  <TableHead>Colaboradores (fim do mês)</TableHead>
                  <TableHead className="text-right">Admissões</TableHead>
                  <TableHead className="pr-4 text-right">Desligamentos</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.pessoal.serie.map((s) => (
                  <TableRow key={s.mes}>
                    <TableCell className="pl-4 text-sm">{s.rotulo}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${(s.headcount / maxSerie) * 100}%` }} />
                        </div>
                        <span className="tabular text-sm">{s.headcount}</span>
                      </div>
                    </TableCell>
                    <TableCell className="tabular text-right text-sm">{s.admissoes}</TableCell>
                    <TableCell className="tabular pr-4 text-right text-sm">{s.desligamentos}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {r.pessoal.porEmpresa.length > 1 && (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-3">
                <CardTitle className="text-sm">Por empresa</CardTitle>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Empresa</TableHead>
                    <TableHead className="text-right">No fim</TableHead>
                    <TableHead className="text-right">Admissões</TableHead>
                    <TableHead className="pr-4 text-right">Desligamentos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.pessoal.porEmpresa.map((e) => (
                    <TableRow key={e.empresa}>
                      <TableCell className="pl-4 text-sm">{e.empresa}</TableCell>
                      <TableCell className="tabular text-right text-sm">{e.headcount}</TableCell>
                      <TableCell className="tabular text-right text-sm">{e.admissoes}</TableCell>
                      <TableCell className="tabular pr-4 text-right text-sm">{e.desligamentos}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Férias e afastamentos</CardTitle>
            <Palmtree className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-3">
              <Dado rotulo="Férias iniciadas" valor={r.ferias.quantidade} />
              <Dado rotulo="Dias de gozo" valor={r.ferias.dias} />
              <Dado rotulo="Dias de abono" valor={r.ferias.diasAbono} />
              <Dado rotulo="Em dobro" valor={r.ferias.emDobro} destaque={r.ferias.emDobro > 0} />
            </dl>
            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">Afastamentos no período</p>
              {r.afastamentos.length === 0 ? (
                <p className="text-muted-foreground">Nenhum afastamento no período.</p>
              ) : (
                <ul className="space-y-1.5">
                  {r.afastamentos.map((a) => (
                    <li key={a.tipo} className="flex justify-between gap-2">
                      <span>{a.rotulo}</span>
                      <span className="tabular text-muted-foreground">
                        {a.iniciados} {a.iniciados === 1 ? "iniciado" : "iniciados"} · {a.dias} dias
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Documentos pendentes</CardTitle>
            <FileWarning className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-xs text-muted-foreground">Situação atual dos vínculos ativos (não depende do período).</p>
            <dl className="grid grid-cols-2 gap-3">
              <Dado rotulo="Vínculos ativos" valor={r.documentos.ativos} />
              <Dado rotulo="Com pendência" valor={r.documentos.comPendencia} destaque={r.documentos.comPendencia > 0} />
              <Dado rotulo="Itens pendentes" valor={r.documentos.itensPendentes} />
              <Dado rotulo="Documentos vencidos" valor={r.documentos.vencidos} destaque={r.documentos.vencidos > 0} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Solicitações</CardTitle>
            <MessageSquare className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-3">
              <Dado rotulo="Abertas no período" valor={r.solicitacoes.abertas} />
              <Dado rotulo="Concluídas" valor={r.solicitacoes.concluidas} />
              <Dado rotulo="Rejeitadas" valor={r.solicitacoes.rejeitadas} />
              <Dado rotulo="Em aberto agora" valor={r.solicitacoes.emAbertoAgora} />
              <Dado rotulo="Tempo médio (dias)" valor={fmt(r.solicitacoes.tempoMedioDias)} />
            </dl>
            {r.solicitacoes.porTipo.length > 0 && (
              <ul className="space-y-1.5">
                {r.solicitacoes.porTipo.map((t) => (
                  <li key={t.tipo} className="flex justify-between gap-2">
                    <span>{t.tipo}</span>
                    <span className="tabular text-muted-foreground">{t.quantidade}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Dado({ rotulo, valor, destaque }: { rotulo: string; valor: number | string; destaque?: boolean }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className={`tabular text-lg font-semibold ${destaque ? "text-atencao" : ""}`}>{valor}</dd>
    </div>
  );
}
