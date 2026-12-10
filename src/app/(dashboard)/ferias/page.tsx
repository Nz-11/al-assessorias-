import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck2, CalendarClock, HeartPulse, Palmtree, TriangleAlert } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarData, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { um, umDe } from "@/lib/params";
import { alertasDesejados } from "@/lib/alertas-geracao";
import { CATEGORIA_DO_TIPO, textoPrazo, tomDoPrazo } from "@/lib/alertas";
import {
  ROTULO_STATUS_FERIAS,
  ROTULO_TIPO_AFASTAMENTO,
  saldosPorPeriodo,
  STATUS_FERIAS_ATIVOS,
  TIPOS_AFASTAMENTO,
  TOM_STATUS_FERIAS,
} from "@/lib/ferias";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormFerias, type ColaboradorFerias } from "./form-ferias";
import { FormAfastamento } from "./form-afastamento";
import { AcoesAfastamento, AcoesFerias } from "./acoes";

export const metadata: Metadata = { title: "Férias e afastamentos" };

const ABAS = ["programacao", "saldos", "afastamentos"] as const;
const STATUS_FILTRO = ["", "CONCLUIDA", "CANCELADA", "todas"] as const;
const AFAST_FILTRO = ["", "encerrados", "todos"] as const;

export default async function Pagina({ searchParams }: PageProps<"/ferias">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const equipe = eEquipe(usuario);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const aba = umDe(sp.aba, ABAS, "programacao") || "programacao";
  const statusFiltro = umDe(sp.status, STATUS_FILTRO);
  const afastFiltro = umDe(sp.situacao, AFAST_FILTRO);
  const tipoAfast = umDe(sp.tipo, TIPOS_AFASTAMENTO);
  const dataHoje = hoje();
  const hojeIso = paraIso(dataHoje);

  const colabIds = await db.colaborador.findMany({
    where: { ...whereEmpresa(escopo), situacao: { not: "DESLIGADO" } },
    select: { id: true, nome: true, dataAdmissao: true, situacao: true, empresa: { select: { nomeFantasia: true, corAba: true } } },
    orderBy: { nome: "asc" },
  });
  const colaboradorFiltro = um(sp.colaborador);
  const filtroColab = colabIds.some((c) => c.id === colaboradorFiltro) ? colaboradorFiltro : "";

  const whereFerias: Prisma.FeriasWhereInput = { ...whereEmpresa(escopo) };
  if (statusFiltro === "") whereFerias.status = { in: [...STATUS_FERIAS_ATIVOS] };
  else if (statusFiltro !== "todas") whereFerias.status = statusFiltro;
  if (filtroColab) whereFerias.colaboradorId = filtroColab;

  const whereAfast: Prisma.AfastamentoWhereInput = { ...whereEmpresa(escopo) };
  if (afastFiltro === "") whereAfast.retornoEfetivo = null;
  else if (afastFiltro === "encerrados") whereAfast.retornoEfetivo = { not: null };
  if (tipoAfast) whereAfast.tipo = tipoAfast;
  if (filtroColab) whereAfast.colaboradorId = filtroColab;

  const [ferias, feriasSaldo, afastamentos, emGozo, proximas, afastadosAgora, prazos] = await Promise.all([
    db.ferias.findMany({
      where: whereFerias,
      orderBy: { inicio: statusFiltro === "" ? "asc" : "desc" },
      take: 200,
      include: { colaborador: { select: { id: true, nome: true } }, empresa: { select: { nomeFantasia: true, corAba: true } }, periodoAquisitivo: { select: { inicio: true, fim: true } } },
    }),
    db.ferias.findMany({
      where: { ...whereEmpresa(escopo), status: { not: "CANCELADA" } },
      select: { colaboradorId: true, dias: true, diasAbono: true, inicio: true, status: true, periodoAquisitivo: { select: { inicio: true } } },
    }),
    db.afastamento.findMany({
      where: whereAfast,
      orderBy: { inicio: "desc" },
      take: 200,
      include: { colaborador: { select: { id: true, nome: true } }, empresa: { select: { nomeFantasia: true, corAba: true } } },
    }),
    db.ferias.count({ where: { ...whereEmpresa(escopo), status: "EM_GOZO" } }),
    db.ferias.count({ where: { ...whereEmpresa(escopo), status: { in: ["PROGRAMADA", "AVISADA", "PAGA"] }, inicio: { gte: dataHoje, lte: somarDias(dataHoje, 30) } } }),
    db.afastamento.count({ where: { ...whereEmpresa(escopo), retornoEfetivo: null } }),
    Promise.all(escopo.empresaIds.map((id) => alertasDesejados(id, dataHoje))).then((l) =>
      l
        .flat()
        .filter((a) => ["ferias", "afastamento"].includes(CATEGORIA_DO_TIPO[a.tipo]))
        .sort((a, b) => a.vencimento.getTime() - b.vencimento.getTime()),
    ),
  ]);

  // Saldos por colaborador (períodos completos)
  const saldos = colabIds.map((c) => {
    const usadas = feriasSaldo.filter((f) => f.colaboradorId === c.id).map((f) => ({ inicioPeriodo: f.periodoAquisitivo.inicio, dias: f.dias, diasAbono: f.diasAbono }));
    const periodos = saldosPorPeriodo(c.dataAdmissao, dataHoje, usadas);
    const abertos = periodos.filter((p) => p.saldo > 0);
    const proxima = feriasSaldo
      .filter((f) => f.colaboradorId === c.id && ["PROGRAMADA", "AVISADA", "PAGA", "EM_GOZO"].includes(f.status))
      .sort((a, b) => a.inicio.getTime() - b.inicio.getTime())[0];
    const abonoUsado = new Set(
      feriasSaldo.filter((f) => f.colaboradorId === c.id && f.diasAbono > 0).map((f) => f.periodoAquisitivo.inicio.getTime()),
    );
    return { c, periodos, abertos, proxima, abonoUsado };
  });
  const vencidas = saldos.filter((s) => s.abertos.some((p) => p.limiteConcessivo < dataHoje)).length;
  const paraForm: ColaboradorFerias[] = saldos.map((s) => ({
    id: s.c.id,
    nome: s.c.nome,
    empresa: escopo.todas ? s.c.empresa.nomeFantasia : undefined,
    periodos: s.abertos.map((p) => ({
      inicio: paraIso(p.inicio),
      fim: paraIso(p.fim),
      limite: paraIso(p.limiteConcessivo),
      saldo: p.saldo,
      abonoUsado: s.abonoUsado.has(p.inicio.getTime()),
      vencido: p.limiteConcessivo < dataHoje,
    })),
  }));

  const link = (extras: Record<string, string | undefined>) =>
    comEmpresa("/ferias", selecionada, { aba: aba === "programacao" ? undefined : aba, colaborador: filtroColab || undefined, ...extras });
  const opcoesColab = colabIds.map((c) => ({ valor: c.id, rotulo: escopo.todas ? `${c.nome} · ${c.empresa.nomeFantasia}` : c.nome }));

  return (
    <>
      <CabecalhoPagina
        titulo="Férias e afastamentos"
        descricao={nomeDoEscopo(escopo)}
        acoes={
          equipe &&
          colabIds.length > 0 && (
            <>
              <FormAfastamento
                hojeIso={hojeIso}
                colaboradores={colabIds.filter((c) => c.situacao !== "AFASTADO" && c.situacao !== "FERIAS").map((c) => ({ id: c.id, nome: c.nome, empresa: escopo.todas ? c.empresa.nomeFantasia : undefined }))}
              />
              <FormFerias colaboradores={paraForm} />
            </>
          )
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Em gozo agora" icone={Palmtree} valor={emGozo} tom="ok" detalhe="Férias iniciadas e não concluídas" />
        <Indicador titulo="Início em até 30 dias" icone={CalendarClock} valor={proximas} tom={proximas ? "info" : undefined} detalhe="Programadas, avisadas ou pagas" />
        <Indicador titulo="Com férias vencidas" icone={TriangleAlert} valor={vencidas} tom={vencidas ? "critico" : undefined} detalhe="Saldo após o limite concessivo (em dobro)" />
        <Indicador titulo="Afastados agora" icone={HeartPulse} valor={afastadosAgora} tom={afastadosAgora ? "atencao" : undefined} detalhe="Afastamentos sem retorno registrado" />
      </div>

      {prazos.length > 0 && (
        <Card className="mb-6 gap-0 py-0">
          <CardHeader className="border-b py-3">
            <CardTitle className="text-sm">Prazos relevantes</CardTitle>
          </CardHeader>
          <ul className="divide-y">
            {prazos.slice(0, 8).map((p) => {
              const d = diasEntre(dataHoje, p.vencimento);
              return (
                <li key={p.chave} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{p.titulo}</span>
                    {p.descricao && <span className="block text-xs text-muted-foreground">{p.descricao}</span>}
                  </span>
                  <StatusBadge tom={tomDoPrazo(d)}>
                    {formatarData(p.vencimento)} · {textoPrazo(d)}
                  </StatusBadge>
                </li>
              );
            })}
          </ul>
          {prazos.length > 8 && equipe && (
            <div className="border-t px-4 py-2 text-xs">
              <Link href={comEmpresa("/alertas", selecionada)} className="text-primary hover:underline">
                Ver todos os {prazos.length} prazos na central de alertas
              </Link>
            </div>
          )}
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmentos
          rotulo="Visão"
          ativo={aba}
          link={(v) => comEmpresa("/ferias", selecionada, { aba: v === "programacao" ? undefined : v, colaborador: filtroColab || undefined })}
          opcoes={[
            { valor: "programacao", rotulo: "Programação de férias" },
            { valor: "saldos", rotulo: "Saldos por colaborador" },
            { valor: "afastamentos", rotulo: "Afastamentos", contagem: afastadosAgora },
          ]}
        />
        {colabIds.length > 0 && <FiltroSelect parametro="colaborador" rotulo="Colaborador" rotuloTodos="Todos os colaboradores" opcoes={opcoesColab} className="w-64" />}
      </div>

      {aba === "programacao" && (
        <Card className="gap-0 py-0">
          <CardHeader className="flex flex-col gap-3 border-b py-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">Férias</CardTitle>
            <Segmentos
              rotulo="Situação"
              ativo={statusFiltro}
              link={(v) => link({ status: v || undefined })}
              opcoes={[
                { valor: "", rotulo: "Em aberto" },
                { valor: "CONCLUIDA", rotulo: "Concluídas" },
                { valor: "CANCELADA", rotulo: "Canceladas" },
                { valor: "todas", rotulo: "Todas" },
              ]}
            />
          </CardHeader>
          {ferias.length === 0 ? (
            <EstadoVazio
              icone={CalendarCheck2}
              titulo="Nenhuma férias neste filtro"
              descricao={equipe ? "Programe férias pelo botão acima ou pela aba Saldos por colaborador." : "As férias programadas pela equipe aparecem aqui."}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Colaborador</TableHead>
                  <TableHead>Gozo</TableHead>
                  <TableHead className="hidden lg:table-cell">Prazos</TableHead>
                  <TableHead>Situação</TableHead>
                  {equipe && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ferias.map((f) => {
                  const fim = somarDias(f.inicio, f.dias - 1);
                  const avisoAtrasado = f.status === "PROGRAMADA" && f.dataLimiteAviso < dataHoje;
                  const pagtoAtrasado = (f.status === "PROGRAMADA" || f.status === "AVISADA") && f.dataLimitePagamento < dataHoje;
                  return (
                    <TableRow key={f.id}>
                      <TableCell className="pl-4">
                        <Link href={comEmpresa(`/colaboradores/${f.colaborador.id}`, selecionada)} className="font-medium hover:underline">
                          {f.colaborador.nome}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          Aquisitivo {formatarData(f.periodoAquisitivo.inicio)} a {formatarData(f.periodoAquisitivo.fim)}
                          {escopo.todas && ` · ${f.empresa.nomeFantasia}`}
                        </div>
                      </TableCell>
                      <TableCell className="tabular text-sm">
                        {formatarData(f.inicio)} a {formatarData(fim)}
                        <div className="text-xs text-muted-foreground">
                          {f.dias} dias{f.diasAbono > 0 && ` + ${f.diasAbono} de abono`}
                          {f.emDobro && <span className="ml-1 font-medium text-critico">· em dobro</span>}
                        </div>
                      </TableCell>
                      <TableCell className="tabular hidden text-xs lg:table-cell">
                        <span className={avisoAtrasado ? "font-medium text-critico" : "text-muted-foreground"}>Aviso até {formatarData(f.dataLimiteAviso)}</span>
                        <br />
                        <span className={pagtoAtrasado ? "font-medium text-critico" : "text-muted-foreground"}>Pagamento até {formatarData(f.dataLimitePagamento)}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge tom={avisoAtrasado || pagtoAtrasado ? "critico" : TOM_STATUS_FERIAS[f.status]}>{ROTULO_STATUS_FERIAS[f.status]}</StatusBadge>
                      </TableCell>
                      {equipe && (
                        <TableCell>
                          <AcoesFerias id={f.id} status={f.status} nome={f.colaborador.nome} podeIniciar={f.inicio <= dataHoje} />
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {aba === "saldos" && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Saldos de férias</CardTitle>
            <p className="text-xs text-muted-foreground">Períodos aquisitivos completos, calculados pela data de admissão. O saldo já desconta as férias programadas.</p>
          </CardHeader>
          {saldos.length === 0 ? (
            <EstadoVazio icone={Palmtree} titulo="Nenhum colaborador ativo" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Colaborador</TableHead>
                  <TableHead>Períodos com saldo</TableHead>
                  <TableHead className="hidden md:table-cell">Próximas férias</TableHead>
                  {equipe && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {saldos
                  .filter((s) => !filtroColab || s.c.id === filtroColab)
                  .map((s) => {
                    const emAquisicao = s.periodos.length === 0;
                    return (
                      <TableRow key={s.c.id}>
                        <TableCell className="pl-4">
                          <Link href={comEmpresa(`/colaboradores/${s.c.id}`, selecionada)} className="font-medium hover:underline">
                            {s.c.nome}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            Admissão {formatarData(s.c.dataAdmissao)}
                            {escopo.todas && ` · ${s.c.empresa.nomeFantasia}`}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {emAquisicao ? (
                            <span className="text-muted-foreground">1º período em aquisição</span>
                          ) : s.abertos.length === 0 ? (
                            <span className="text-muted-foreground">Sem saldo pendente</span>
                          ) : (
                            <ul className="space-y-1">
                              {s.abertos.map((p) => {
                                const d = diasEntre(dataHoje, p.limiteConcessivo);
                                return (
                                  <li key={p.inicio.toISOString()} className="flex flex-wrap items-center gap-2">
                                    <span className="tabular">
                                      {formatarData(p.inicio)} a {formatarData(p.fim)} · <strong>{p.saldo} dias</strong>
                                    </span>
                                    <StatusBadge tom={d < 0 ? "critico" : d <= 90 ? "atencao" : "neutro"}>
                                      {d < 0 ? "Vencido (em dobro)" : `Limite ${formatarData(p.limiteConcessivo)}`}
                                    </StatusBadge>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </TableCell>
                        <TableCell className="tabular hidden text-sm md:table-cell">
                          {s.proxima ? (
                            <>
                              {formatarData(s.proxima.inicio)} · {s.proxima.dias} dias
                              <span className="block text-xs text-muted-foreground">{ROTULO_STATUS_FERIAS[s.proxima.status]}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        {equipe && (
                          <TableCell>
                            {s.abertos.length > 0 && (
                              <FormFerias
                                colaboradores={paraForm}
                                colaboradorPadrao={s.c.id}
                                gatilho={
                                  <Button size="sm" variant="outline">
                                    Programar
                                  </Button>
                                }
                              />
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {aba === "afastamentos" && (
        <Card className="gap-0 py-0">
          <CardHeader className="flex flex-col gap-3 border-b py-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">Afastamentos</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Segmentos
                rotulo="Situação"
                ativo={afastFiltro}
                link={(v) => link({ aba: "afastamentos", situacao: v || undefined, tipo: tipoAfast || undefined })}
                opcoes={[
                  { valor: "", rotulo: "Em curso" },
                  { valor: "encerrados", rotulo: "Encerrados" },
                  { valor: "todos", rotulo: "Todos" },
                ]}
              />
              <FiltroSelect parametro="tipo" rotulo="Motivo" rotuloTodos="Todos os motivos" className="w-52" opcoes={TIPOS_AFASTAMENTO.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_AFASTAMENTO[t] }))} />
            </div>
          </CardHeader>
          {afastamentos.length === 0 ? (
            <EstadoVazio icone={HeartPulse} titulo="Nenhum afastamento neste filtro" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Colaborador</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead>Período</TableHead>
                  {equipe && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {afastamentos.map((a) => {
                  const atrasado = !a.retornoEfetivo && a.retornoPrevisto && a.retornoPrevisto < dataHoje;
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4">
                        <Link href={comEmpresa(`/colaboradores/${a.colaborador.id}`, selecionada)} className="font-medium hover:underline">
                          {a.colaborador.nome}
                        </Link>
                        {escopo.todas && <div className="text-xs text-muted-foreground">{a.empresa.nomeFantasia}</div>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {ROTULO_TIPO_AFASTAMENTO[a.tipo]}
                        <div className="text-xs text-muted-foreground">
                          {equipe && a.cid && <>CID {a.cid} · </>}
                          {a.numeroCat && <>CAT {a.numeroCat} · </>}
                          {a.exigeAsoRetorno && "exige ASO de retorno"}
                        </div>
                      </TableCell>
                      <TableCell className="tabular text-sm">
                        desde {formatarData(a.inicio)}
                        <div className="text-xs">
                          {a.retornoEfetivo ? (
                            <span className="text-muted-foreground">retornou em {formatarData(a.retornoEfetivo)}</span>
                          ) : a.retornoPrevisto ? (
                            <span className={atrasado ? "font-medium text-critico" : "text-muted-foreground"}>
                              retorno previsto {formatarData(a.retornoPrevisto)}
                              {atrasado && " (passou)"}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">sem previsão de retorno</span>
                          )}
                        </div>
                      </TableCell>
                      {equipe && (
                        <TableCell>
                          {!a.retornoEfetivo && (
                            <AcoesAfastamento id={a.id} nome={a.colaborador.nome} inicioIso={paraIso(somarDias(a.inicio, 1))} retornoPrevistoIso={paraIso(a.retornoPrevisto)} hojeIso={hojeIso} />
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {!equipe && (
        <CardContent className="mt-4 px-0 text-xs text-muted-foreground">Consulta somente leitura. Para programar férias ou informar afastamentos, abra uma solicitação.</CardContent>
      )}
    </>
  );
}
