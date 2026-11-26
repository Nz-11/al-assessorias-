import type { Metadata } from "next";
import Link from "next/link";
import { AlarmClockMinus, CalendarX2, Clock, Hourglass, Info, Timer } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { hoje } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { fimDoMes, inicioDoMes, lerMes, mesDeData, mesIso, mesmoMes, rotuloMes } from "@/lib/periodo";
import { um, umDe } from "@/lib/params";
import { formatarHoras, formatarSemanal } from "@/lib/ponto";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { NavegacaoMes } from "@/components/navegacao-mes";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AbrirPeriodo, FormJornada, LinhaApuracao, StatusPeriodo } from "./componentes";

export const metadata: Metadata = { title: "Ponto e jornada" };

const ABAS = ["apuracao", "jornadas"] as const;

export default async function Pagina({ searchParams }: PageProps<"/ponto">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const aba = umDe(sp.aba, ABAS, "apuracao") || "apuracao";
  const atual = mesDeData(hoje());
  const mes = lerMes(sp.mes, atual);
  const inicio = inicioDoMes(mes);
  const fim = fimDoMes(mes);
  const futuro = mes.ano * 12 + mes.mes > atual.ano * 12 + atual.mes;

  // Colaboradores com vínculo no mês (admitidos até o fim e não desligados antes do início)
  const colaboradores = await db.colaborador.findMany({
    where: {
      ...whereEmpresa(escopo),
      ...(aba === "jornadas" ? { situacao: { not: "DESLIGADO" as const } } : { dataAdmissao: { lte: fim }, OR: [{ dataDesligamento: null }, { dataDesligamento: { gte: inicio } }] }),
    },
    select: { id: true, nome: true, matricula: true, cargo: true, jornada: true, jornadaSemanalMin: true, empresaId: true, empresa: { select: { nomeFantasia: true, jornadaPadrao: true, jornadaSemanalMin: true } } },
    orderBy: { nome: "asc" },
  });
  const filtroColab = colaboradores.some((c) => c.id === um(sp.colaborador)) ? um(sp.colaborador) : "";
  const lista = filtroColab ? colaboradores.filter((c) => c.id === filtroColab) : colaboradores;

  const periodos = await db.periodoApuracao.findMany({
    where: { ...whereEmpresa(escopo), inicio },
    include: { apuracoes: true, empresa: { select: { nomeFantasia: true } } },
  });
  const apuracoes = periodos.flatMap((p) => p.apuracoes).filter((a) => !filtroColab || a.colaboradorId === filtroColab);
  const tot = apuracoes.reduce(
    (s, a) => ({ he50: s.he50 + a.horasExtras50Min, he100: s.he100 + a.horasExtras100Min, faltas: s.faltas + a.faltasDias, atrasos: s.atrasos + a.atrasosMin, saldo: s.saldo + a.bancoSaldoMin }),
    { he50: 0, he100: 0, faltas: 0, atrasos: 0, saldo: 0 },
  );
  const comApuracao = periodos.length > 0;
  const periodo = !escopo.todas ? periodos[0] : undefined;

  const linkAba = (v: string) => comEmpresa("/ponto", selecionada, { aba: v === "apuracao" ? undefined : v, mes: mesmoMes(mes, atual) ? undefined : mesIso(mes), colaborador: filtroColab || undefined });

  return (
    <>
      <CabecalhoPagina
        titulo="Ponto e jornada"
        descricao={`${nomeDoEscopo(escopo)}${aba === "apuracao" ? ` · ${rotuloMes(mes)}` : ""}`}
        acoes={aba === "apuracao" && <NavegacaoMes caminho="/ponto" empresa={selecionada} mes={mes} atual={atual} extras={{ colaborador: filtroColab || undefined }} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmentos
          rotulo="Visão"
          ativo={aba}
          link={linkAba}
          opcoes={[
            { valor: "apuracao", rotulo: "Apuração mensal" },
            { valor: "jornadas", rotulo: "Jornadas" },
          ]}
        />
        {colaboradores.length > 0 && (
          <FiltroSelect
            parametro="colaborador"
            rotulo="Colaborador"
            rotuloTodos="Todos os colaboradores"
            className="w-64"
            opcoes={colaboradores.map((c) => ({ valor: c.id, rotulo: escopo.todas ? `${c.nome} · ${c.empresa.nomeFantasia}` : c.nome }))}
          />
        )}
      </div>

      {aba === "apuracao" && (
        <>
          <div className="mb-4 flex gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" />
            <p>
              A apuração recebe os totais do mês vindos do relógio ou sistema de ponto da empresa (horas extras, faltas, atrasos e banco de horas). O registro de batidas
              (entrada e saída) não faz parte da estrutura atual do sistema.
            </p>
          </div>

          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Indicador titulo="Horas extras 50%" icone={Timer} valor={comApuracao ? formatarHoras(tot.he50) : null} detalhe={comApuracao ? `100%: ${formatarHoras(tot.he100)}` : "Sem apuração no mês"} />
            <Indicador titulo="Faltas" icone={CalendarX2} valor={comApuracao ? tot.faltas : null} tom={tot.faltas ? "critico" : undefined} detalhe={comApuracao ? "dias no mês" : "Sem apuração no mês"} />
            <Indicador titulo="Atrasos" icone={AlarmClockMinus} valor={comApuracao ? formatarHoras(tot.atrasos) : null} tom={tot.atrasos ? "atencao" : undefined} detalhe={comApuracao ? "horas no mês" : "Sem apuração no mês"} />
            <Indicador titulo="Saldo do banco de horas" icone={Hourglass} valor={comApuracao ? formatarHoras(tot.saldo, true) : null} detalhe={comApuracao ? "acumulado até este mês" : "Sem apuração no mês"} />
          </div>

          {escopo.todas ? (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-base">Apuração por empresa</CardTitle>
                <p className="text-xs text-muted-foreground">Selecione uma empresa nas abas do topo para lançar ou fechar a apuração.</p>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Empresa</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Lançados</TableHead>
                    <TableHead className="pr-4 text-right">Faltas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {escopo.empresas.map((e) => {
                    const p = periodos.find((x) => x.empresaId === e.id);
                    const ativos = colaboradores.filter((c) => c.empresaId === e.id).length;
                    return (
                      <TableRow key={e.id}>
                        <TableCell className="pl-4">
                          <Link href={comEmpresa("/ponto", e.id, { mes: mesmoMes(mes, atual) ? undefined : mesIso(mes) })} className="flex items-center gap-2 font-medium hover:underline">
                            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: e.corAba }} />
                            {e.nomeFantasia}
                          </Link>
                        </TableCell>
                        <TableCell>{p ? <StatusBadge tom={p.fechado ? "ok" : "atencao"}>{p.fechado ? "Fechado" : "Em apuração"}</StatusBadge> : <StatusBadge tom="neutro">Não iniciada</StatusBadge>}</TableCell>
                        <TableCell className="tabular text-right text-sm">
                          {p ? p.apuracoes.length : 0}/{ativos}
                        </TableCell>
                        <TableCell className="tabular pr-4 text-right text-sm">{p ? p.apuracoes.reduce((s, a) => s + a.faltasDias, 0) : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          ) : !periodo ? (
            <Card>
              <EstadoVazio
                icone={Clock}
                titulo={`Apuração de ${rotuloMes(mes).toLowerCase()} não iniciada`}
                descricao={futuro ? "Não é possível abrir a apuração de um mês futuro." : "Abra o período para lançar os totais de cada colaborador."}
              >
                {!futuro && escopo.empresaId && (
                  <div className="mt-2">
                    <AbrirPeriodo empresaId={escopo.empresaId} mes={mesIso(mes)} rotulo={rotuloMes(mes).toLowerCase()} />
                  </div>
                )}
              </EstadoVazio>
            </Card>
          ) : (
            <Card className="gap-0 py-0">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b py-4">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    Lançamentos do mês
                    <StatusBadge tom={periodo.fechado ? "ok" : "atencao"}>{periodo.fechado ? "Fechado" : "Em apuração"}</StatusBadge>
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">Horas no formato h:mm. No banco de horas, use − para débito. O saldo acumula os meses anteriores.</p>
                </div>
                <StatusPeriodo periodoId={periodo.id} fechado={periodo.fechado} podeReabrir={usuario.perfil === "ADMIN"} />
              </CardHeader>
              {lista.length === 0 ? (
                <EstadoVazio icone={Clock} titulo="Nenhum colaborador com vínculo neste mês" />
              ) : (
                <div>
                  <div className="hidden grid-cols-[minmax(10rem,1fr)_repeat(5,5rem)_6rem_auto] gap-2 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
                    <span>Colaborador</span>
                    <span className="text-right">HE 50%</span>
                    <span className="text-right">HE 100%</span>
                    <span className="text-right">Faltas</span>
                    <span className="text-right">Atrasos</span>
                    <span className="text-right">Banco ±</span>
                    <span className="text-right">Saldo</span>
                    <span className="w-9" />
                  </div>
                  {lista.map((c) => {
                    const a = periodo.apuracoes.find((x) => x.colaboradorId === c.id);
                    return (
                      <LinhaApuracao
                        key={`${c.id}-${a?.bancoMovimentoMin ?? "n"}-${periodo.fechado}`}
                        nome={c.nome}
                        detalhe={`${c.matricula ? `${c.matricula} · ` : ""}${c.jornada}${a ? "" : " · sem lançamento"}`}
                        saldo={a ? formatarHoras(a.bancoSaldoMin, true) : "—"}
                        bloqueado={periodo.fechado}
                        valores={{
                          periodoId: periodo.id,
                          colaboradorId: c.id,
                          horasExtras50: a ? formatarHoras(a.horasExtras50Min) : "",
                          horasExtras100: a ? formatarHoras(a.horasExtras100Min) : "",
                          faltasDias: a?.faltasDias ?? 0,
                          atrasos: a ? formatarHoras(a.atrasosMin) : "",
                          bancoMovimento: a ? formatarHoras(a.bancoMovimentoMin).replace("−", "-") : "",
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {aba === "jornadas" && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Jornadas de trabalho</CardTitle>
            <p className="text-xs text-muted-foreground">A jornada padrão de cada empresa é definida no cadastro da empresa. Diferenças aparecem destacadas.</p>
          </CardHeader>
          {lista.length === 0 ? (
            <EstadoVazio icone={Clock} titulo="Nenhum colaborador ativo" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Colaborador</TableHead>
                  <TableHead>Horários</TableHead>
                  <TableHead className="text-right">Semana</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.map((c) => {
                  const diferente = c.jornadaSemanalMin !== c.empresa.jornadaSemanalMin;
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="pl-4">
                        <Link href={comEmpresa(`/colaboradores/${c.id}`, selecionada)} className="font-medium hover:underline">
                          {c.nome}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {c.cargo}
                          {escopo.todas && ` · ${c.empresa.nomeFantasia}`}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-64 text-sm whitespace-normal">
                        {c.jornada}
                        {c.jornada !== c.empresa.jornadaPadrao && <span className="block text-xs text-muted-foreground">Padrão da empresa: {c.empresa.jornadaPadrao}</span>}
                      </TableCell>
                      <TableCell className="tabular text-right text-sm">
                        {formatarSemanal(c.jornadaSemanalMin)}
                        {diferente && <span className="block text-xs text-atencao">padrão {formatarSemanal(c.empresa.jornadaSemanalMin)}</span>}
                      </TableCell>
                      <TableCell>
                        <FormJornada nome={c.nome} valores={{ colaboradorId: c.id, jornada: c.jornada, jornadaSemanalHoras: String(c.jornadaSemanalMin / 60).replace(".", ",") }} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
