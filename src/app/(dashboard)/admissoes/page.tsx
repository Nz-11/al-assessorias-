import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CheckCircle2, ClipboardList, TriangleAlert, UserPlus } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarData, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { inicioDoMes, mesDeData } from "@/lib/periodo";
import { umDe } from "@/lib/params";
import { ETAPAS_ABERTAS, ROTULO_ETAPA_ADMISSAO, TOM_ETAPA_ADMISSAO } from "@/lib/admissoes";
import { mascararCpf } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormAdmissao } from "./form-admissao";

export const metadata: Metadata = { title: "Admissões" };

const FILTROS = ["", "DOCUMENTACAO", "EXAME_ADMISSIONAL", "CONTRATO_ESOCIAL", "CONCLUIDA", "CANCELADA", "todas"] as const;

export default async function Pagina({ searchParams }: PageProps<"/admissoes">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const filtro = umDe(sp.etapa, FILTROS);
  const dataHoje = hoje();
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;

  // Filtros só com valores de etapa que já existem no banco (CANCELADA = "nem aberta nem concluída").
  const where: Prisma.AdmissaoWhereInput = { ...whereEmpresa(escopo) };
  if (filtro === "") where.etapa = { in: [...ETAPAS_ABERTAS] };
  else if (filtro === "CANCELADA") where.etapa = { notIn: [...ETAPAS_ABERTAS, "CONCLUIDA"] };
  else if (filtro !== "todas") where.etapa = filtro;

  const [admissoes, contagens, empresas, concluidasMes] = await Promise.all([
    db.admissao.findMany({
      where,
      orderBy: [{ dataPrevista: "asc" }, { criadoEm: "asc" }],
      take: 200,
      include: {
        empresa: { select: { nomeFantasia: true, corAba: true } },
        checklist: { select: { feito: true } },
        colaborador: { select: { id: true } },
      },
    }),
    db.admissao.groupBy({ by: ["etapa"], where: whereEmpresa(escopo), _count: { _all: true } }),
    db.empresa.findMany({ where: { id: { in: escopo.empresaIds }, ativa: true }, select: { id: true, nomeFantasia: true, jornadaPadrao: true }, orderBy: { nomeFantasia: "asc" } }),
    db.admissao.count({ where: { ...whereEmpresa(escopo), etapa: "CONCLUIDA", colaborador: { dataAdmissao: { gte: inicioDoMes(mesDeData(dataHoje)) } } } }),
  ]);

  const conta = Object.fromEntries(contagens.map((c) => [c.etapa, c._count._all])) as Record<string, number>;
  const abertas = ETAPAS_ABERTAS.reduce((s, e) => s + (conta[e] ?? 0), 0);
  const [proximas, atrasadas] = await Promise.all([
    db.admissao.count({ where: { ...whereEmpresa(escopo), etapa: { in: [...ETAPAS_ABERTAS] }, dataPrevista: { gte: dataHoje, lte: somarDias(dataHoje, 7) } } }),
    db.admissao.count({ where: { ...whereEmpresa(escopo), etapa: { in: [...ETAPAS_ABERTAS] }, dataPrevista: { lt: dataHoje } } }),
  ]);
  const total = contagens.reduce((s, c) => s + c._count._all, 0);
  const canceladas = total - abertas - (conta.CONCLUIDA ?? 0);

  const opcoes = [
    { valor: "", rotulo: "Em andamento", contagem: abertas },
    ...ETAPAS_ABERTAS.map((e) => ({ valor: e, rotulo: ROTULO_ETAPA_ADMISSAO[e], contagem: conta[e] ?? 0 })),
    { valor: "CONCLUIDA", rotulo: "Concluídas", contagem: conta.CONCLUIDA ?? 0 },
    { valor: "CANCELADA", rotulo: "Canceladas", contagem: canceladas },
    { valor: "todas", rotulo: "Todas", contagem: total },
  ];

  return (
    <>
      <CabecalhoPagina
        titulo="Admissões"
        descricao={nomeDoEscopo(escopo)}
        acoes={
          empresas.length > 0 && (
            <FormAdmissao
              key={selecionada ?? "nenhuma"}
              empresas={empresas.map((e) => ({ id: e.id, nome: e.nomeFantasia, jornadaPadrao: e.jornadaPadrao }))}
              empresaPadrao={escopo.empresaId}
              hojeIso={paraIso(dataHoje)}
              empresaParam={selecionada}
            />
          )
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Em andamento" icone={ClipboardList} valor={abertas} detalhe="Admissões abertas" />
        <Indicador titulo="Início em até 7 dias" icone={CalendarClock} valor={proximas} tom={proximas > 0 ? "atencao" : undefined} detalhe="Precisam estar concluídas antes do início" />
        <Indicador titulo="Início já passou" icone={TriangleAlert} valor={atrasadas} tom={atrasadas > 0 ? "critico" : undefined} detalhe="Abertas com data prevista vencida" />
        <Indicador titulo="Concluídas no mês" icone={CheckCircle2} valor={concluidasMes} tom="ok" detalhe="Colaboradores admitidos neste mês" />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <CardTitle className="text-base">Processos</CardTitle>
          <Segmentos opcoes={opcoes} ativo={filtro} rotulo="Etapa" link={(v) => comEmpresa("/admissoes", selecionada, { etapa: v || undefined })} />
        </CardHeader>
        {admissoes.length === 0 ? (
          <EstadoVazio
            icone={UserPlus}
            titulo={total === 0 ? "Nenhuma admissão registrada" : "Nenhuma admissão neste filtro"}
            descricao={
              empresas.length === 0
                ? "Nenhuma empresa ativa no seu acesso."
                : total === 0
                  ? "Abra um processo pelo botão Nova admissão. O colaborador é cadastrado automaticamente ao concluir."
                  : "Escolha outra etapa acima."
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Candidato</TableHead>
                {escopo.todas && <TableHead className="hidden lg:table-cell">Empresa</TableHead>}
                <TableHead className="hidden sm:table-cell">Início previsto</TableHead>
                <TableHead className="hidden md:table-cell">Checklist</TableHead>
                <TableHead>Etapa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {admissoes.map((a) => {
                const feitos = a.checklist.filter((i) => i.feito).length;
                const aberta = (ETAPAS_ABERTAS as readonly string[]).includes(a.etapa);
                const dias = diasEntre(dataHoje, a.dataPrevista);
                return (
                  <TableRow key={a.id} className="relative">
                    <TableCell className="pl-4">
                      <Link href={comEmpresa(`/admissoes/${a.id}`, selecionada)} className="font-medium after:absolute after:inset-0 hover:underline">
                        {a.nome}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {a.cargo} · <span className="tabular">{mascararCpf(a.cpf)}</span>
                      </div>
                    </TableCell>
                    {escopo.todas && (
                      <TableCell className="hidden text-sm lg:table-cell">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: a.empresa.corAba }} />
                          {a.empresa.nomeFantasia}
                        </span>
                      </TableCell>
                    )}
                    <TableCell className="tabular hidden text-sm sm:table-cell">
                      {formatarData(a.dataPrevista)}
                      {aberta && dias < 0 && <span className="block text-xs text-critico">há {-dias} dias</span>}
                      {aberta && dias >= 0 && dias <= 7 && <span className="block text-xs text-atencao">{dias === 0 ? "hoje" : `em ${dias} dias`}</span>}
                    </TableCell>
                    <TableCell className="tabular hidden text-sm md:table-cell">
                      {feitos}/{a.checklist.length}
                      <div className="mt-1 h-1 w-20 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${a.checklist.length ? (feitos / a.checklist.length) * 100 : 0}%` }} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge tom={TOM_ETAPA_ADMISSAO[a.etapa]}>{ROTULO_ETAPA_ADMISSAO[a.etapa]}</StatusBadge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}
