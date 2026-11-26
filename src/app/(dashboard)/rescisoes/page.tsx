import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CalendarClock, ClipboardList, TriangleAlert, UserMinus } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, fimExperiencia, formatarData, formatarMoeda, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { inicioDoMes, mesDeData } from "@/lib/periodo";
import { umDe } from "@/lib/params";
import { ETAPAS_RESCISAO_ABERTAS, ROTULO_ETAPA_RESCISAO, ROTULO_TIPO_RESCISAO, TOM_ETAPA_RESCISAO } from "@/lib/rescisoes";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormRescisao } from "./form-rescisao";

export const metadata: Metadata = { title: "Rescisões" };

const FILTROS = ["", ...ETAPAS_RESCISAO_ABERTAS, "HOMOLOGADA", "CANCELADA", "todas"] as const;

export default async function Pagina({ searchParams }: PageProps<"/rescisoes">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const filtro = umDe(sp.etapa, FILTROS);
  const dataHoje = hoje();

  const where: Prisma.RescisaoWhereInput = { ...whereEmpresa(escopo) };
  if (filtro === "") where.etapa = { in: [...ETAPAS_RESCISAO_ABERTAS] };
  else if (filtro === "CANCELADA") where.etapa = { notIn: [...ETAPAS_RESCISAO_ABERTAS, "HOMOLOGADA"] };
  else if (filtro !== "todas") where.etapa = filtro;

  const abertas = { ...whereEmpresa(escopo), etapa: { in: [...ETAPAS_RESCISAO_ABERTAS] } };
  const [rescisoes, contagens, venceEm5, vencidas, concluidasMes, disponiveis] = await Promise.all([
    db.rescisao.findMany({
      where,
      orderBy: [{ prazoPagamento: "asc" }],
      take: 200,
      include: { colaborador: { select: { id: true, nome: true, cargo: true } }, empresa: { select: { nomeFantasia: true, corAba: true } } },
    }),
    db.rescisao.groupBy({ by: ["etapa"], where: whereEmpresa(escopo), _count: { _all: true } }),
    db.rescisao.count({ where: { ...abertas, pagoEm: null, prazoPagamento: { gte: dataHoje, lte: somarDias(dataHoje, 5) } } }),
    db.rescisao.count({ where: { ...abertas, pagoEm: null, prazoPagamento: { lt: dataHoje } } }),
    db.rescisao.count({ where: { ...whereEmpresa(escopo), etapa: "HOMOLOGADA", ultimoDia: { gte: inicioDoMes(mesDeData(dataHoje)) } } }),
    db.colaborador.findMany({
      where: {
        ...whereEmpresa(escopo),
        situacao: { in: ["ATIVO", "EXPERIENCIA"] },
        rescisoes: { none: { etapa: { in: [...ETAPAS_RESCISAO_ABERTAS] } } },
        empresa: { ativa: true },
      },
      select: { id: true, nome: true, situacao: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true, empresa: { select: { nomeFantasia: true } } },
      orderBy: { nome: "asc" },
    }),
  ]);
  const conta = Object.fromEntries(contagens.map((c) => [c.etapa, c._count._all])) as Record<string, number>;
  const emAberto = ETAPAS_RESCISAO_ABERTAS.reduce((s, e) => s + (conta[e] ?? 0), 0);
  const total = contagens.reduce((s, c) => s + c._count._all, 0);

  return (
    <>
      <CabecalhoPagina
        titulo="Rescisões"
        descricao={nomeDoEscopo(escopo)}
        acoes={
          escopo.empresas.length > 0 && (
            <FormRescisao
              hojeIso={paraIso(dataHoje)}
              empresaParam={selecionada}
              colaboradores={disponiveis.map((c) => {
                const exp = fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2);
                const fim = exp.fim1 >= dataHoje || !exp.fim2 ? exp.fim1 : exp.fim2;
                return {
                  id: c.id,
                  nome: c.nome,
                  empresa: escopo.todas ? c.empresa.nomeFantasia : undefined,
                  admissao: paraIso(c.dataAdmissao),
                  emExperiencia: c.situacao === "EXPERIENCIA",
                  fimExperiencia: c.situacao === "EXPERIENCIA" ? paraIso(fim) : undefined,
                };
              })}
            />
          )
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Em andamento" icone={ClipboardList} valor={emAberto} detalhe="Processos de desligamento abertos" />
        <Indicador titulo="Pagamento em até 5 dias" icone={CalendarClock} valor={venceEm5} tom={venceEm5 ? "atencao" : undefined} detalhe="Prazo de 10 dias do art. 477" />
        <Indicador titulo="Prazo de pagamento vencido" icone={TriangleAlert} valor={vencidas} tom={vencidas ? "critico" : undefined} detalhe="Sujeito à multa do art. 477, §8º" />
        <Indicador titulo="Concluídas no mês" icone={BadgeCheck} valor={concluidasMes} tom="ok" detalhe="Contratos encerrados neste mês" />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <CardTitle className="text-base">Processos</CardTitle>
          <Segmentos
            rotulo="Etapa"
            ativo={filtro}
            link={(v) => comEmpresa("/rescisoes", selecionada, { etapa: v || undefined })}
            opcoes={[
              { valor: "", rotulo: "Em andamento", contagem: emAberto },
              ...ETAPAS_RESCISAO_ABERTAS.map((e) => ({ valor: e, rotulo: ROTULO_ETAPA_RESCISAO[e], contagem: conta[e] ?? 0 })),
              { valor: "HOMOLOGADA", rotulo: "Concluídas", contagem: conta.HOMOLOGADA ?? 0 },
              { valor: "CANCELADA", rotulo: "Canceladas", contagem: total - emAberto - (conta.HOMOLOGADA ?? 0) },
              { valor: "todas", rotulo: "Todas", contagem: total },
            ]}
          />
        </CardHeader>
        {rescisoes.length === 0 ? (
          <EstadoVazio
            icone={UserMinus}
            titulo={total === 0 ? "Nenhum desligamento registrado" : "Nenhum processo neste filtro"}
            descricao={total === 0 ? "Abra um processo pelo botão Abrir desligamento. O colaborador muda para desligado só ao concluir." : "Escolha outra etapa acima."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Colaborador</TableHead>
                <TableHead className="hidden md:table-cell">Tipo</TableHead>
                <TableHead>Último dia · pagamento</TableHead>
                <TableHead className="hidden sm:table-cell text-right">Valor informado</TableHead>
                <TableHead>Etapa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rescisoes.map((r) => {
                const aberta = (ETAPAS_RESCISAO_ABERTAS as readonly string[]).includes(r.etapa);
                const d = diasEntre(dataHoje, r.prazoPagamento);
                return (
                  <TableRow key={r.id} className="relative">
                    <TableCell className="pl-4">
                      <Link href={comEmpresa(`/rescisoes/${r.id}`, selecionada)} className="font-medium after:absolute after:inset-0 hover:underline">
                        {r.colaborador.nome}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {r.colaborador.cargo}
                        {escopo.todas && ` · ${r.empresa.nomeFantasia}`}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{ROTULO_TIPO_RESCISAO[r.tipo]}</TableCell>
                    <TableCell className="tabular text-sm">
                      {formatarData(r.ultimoDia)}
                      <div className={`text-xs ${aberta && !r.pagoEm && d < 0 ? "font-medium text-critico" : aberta && !r.pagoEm && d <= 5 ? "text-atencao" : "text-muted-foreground"}`}>
                        {r.pagoEm ? `pago em ${formatarData(r.pagoEm)}` : `pagar até ${formatarData(r.prazoPagamento)}`}
                      </div>
                    </TableCell>
                    <TableCell className="tabular hidden text-right text-sm sm:table-cell">{r.valorEstimado ? formatarMoeda(r.valorEstimado) : "—"}</TableCell>
                    <TableCell>
                      <StatusBadge tom={TOM_ETAPA_RESCISAO[r.etapa]}>{ROTULO_ETAPA_RESCISAO[r.etapa]}</StatusBadge>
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
