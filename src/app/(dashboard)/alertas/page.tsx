import type { Metadata } from "next";
import Link from "next/link";
import { BellOff, BellRing, CalendarClock, CalendarRange, ChevronRight, Siren } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import type { TipoAlerta } from "@/generated/prisma/enums";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarData, formatarDataHora, hoje, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { umDe } from "@/lib/params";
import { ETAPAS_ABERTAS } from "@/lib/admissoes";
import { PRAZO_DIAS_PRIORIDADE } from "@/lib/solicitacoes";
import {
  CATEGORIA_DO_TIPO,
  CATEGORIAS_ALERTA,
  ROTULO_CATEGORIA_ALERTA,
  ROTULO_STATUS_ALERTA,
  ROTULO_TIPO_ALERTA,
  textoPrazo,
  tomDoPrazo,
  type CategoriaAlerta,
} from "@/lib/alertas";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { AcoesAlerta, Recalcular } from "./componentes";

export const metadata: Metadata = { title: "Alertas e prazos" };

const STATUS = ["", "CONCLUIDO", "IGNORADO", "todos"] as const;

type Linha = {
  chave: string;
  categoria: CategoriaAlerta;
  rotuloTipo: string;
  titulo: string;
  descricao?: string | null;
  vencimento: Date;
  empresa: { nomeFantasia: string; corAba: string };
  href?: string;
  alerta?: { id: string; status: "PENDENTE" | "CONCLUIDO" | "IGNORADO"; concluidoEm: Date | null; concluidoPor: string | null };
};

export default async function Pagina({ searchParams }: PageProps<"/alertas">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const status = umDe(sp.status, STATUS);
  const categoria = umDe(sp.categoria, CATEGORIAS_ALERTA);
  const dataHoje = hoje();

  const where: Prisma.AlertaWhereInput = { ...whereEmpresa(escopo) };
  if (status === "") where.status = "PENDENTE";
  else if (status !== "todos") where.status = status;
  if (categoria) {
    const tipos = (Object.keys(CATEGORIA_DO_TIPO) as TipoAlerta[]).filter((t) => CATEGORIA_DO_TIPO[t] === categoria);
    where.tipo = { in: tipos };
  }
  const incluirDerivados = status === "" || status === "todos";

  const [alertas, pendentesTodos, admissoes, solicitacoes] = await Promise.all([
    db.alerta.findMany({
      where,
      orderBy: [{ vencimento: "asc" }],
      take: 300,
      include: { empresa: { select: { nomeFantasia: true, corAba: true } }, concluidoPor: { select: { nome: true } } },
    }),
    db.alerta.findMany({ where: { ...whereEmpresa(escopo), status: "PENDENTE" }, select: { vencimento: true, tipo: true } }),
    db.admissao.findMany({
      where: { ...whereEmpresa(escopo), etapa: { in: [...ETAPAS_ABERTAS] }, dataPrevista: { lte: somarDias(dataHoje, 7) } },
      select: { id: true, nome: true, dataPrevista: true, empresa: { select: { nomeFantasia: true, corAba: true } }, checklist: { select: { feito: true } } },
    }),
    db.solicitacao.findMany({
      where: { ...whereEmpresa(escopo), status: { in: ["NOVA", "EM_ANDAMENTO"] } },
      select: { id: true, titulo: true, prioridade: true, status: true, criadoEm: true, empresa: { select: { nomeFantasia: true, corAba: true } } },
    }),
  ]);

  const hrefDe = (a: (typeof alertas)[number]): string | undefined => {
    switch (a.referenciaTipo) {
      case "Colaborador":
        return a.referenciaId ? comEmpresa(`/colaboradores/${a.referenciaId}`, selecionada) : undefined;
      case "Ferias":
        return comEmpresa("/ferias", selecionada, { colaborador: a.colaboradorId ?? undefined });
      case "Afastamento":
        return comEmpresa("/ferias", selecionada, { aba: "afastamentos", colaborador: a.colaboradorId ?? undefined });
      case "Rescisao":
        return a.referenciaId ? comEmpresa(`/rescisoes/${a.referenciaId}`, selecionada) : undefined;
      case "Documento":
        return comEmpresa("/documentos", selecionada, { colaborador: a.colaboradorId ?? undefined });
      case "ObrigacaoConfig":
        return comEmpresa(`/empresas/${a.empresaId}`, a.empresaId);
      default:
        return undefined;
    }
  };

  const linhas: Linha[] = alertas.map((a) => ({
    chave: a.id,
    categoria: CATEGORIA_DO_TIPO[a.tipo],
    rotuloTipo: ROTULO_TIPO_ALERTA[a.tipo],
    titulo: a.titulo,
    descricao: a.descricao,
    vencimento: a.vencimento,
    empresa: a.empresa,
    href: hrefDe(a),
    alerta: { id: a.id, status: a.status, concluidoEm: a.concluidoEm, concluidoPor: a.concluidoPor?.nome ?? null },
  }));

  // Pendências operacionais (acompanhadas nos próprios módulos; aparecem aqui para não passarem despercebidas)
  const derivados: Linha[] = [
    ...admissoes.map((a) => {
      const pend = a.checklist.filter((i) => !i.feito).length;
      return {
        chave: `adm-${a.id}`,
        categoria: "admissao" as const,
        rotuloTipo: "Admissão em andamento",
        titulo: `Admissão de ${a.nome}: início em ${formatarData(a.dataPrevista)}`,
        descricao: `${pend} ${pend === 1 ? "item pendente" : "itens pendentes"} no checklist · eSocial S-2200 até o dia anterior ao início.`,
        vencimento: somarDias(a.dataPrevista, -1),
        empresa: a.empresa,
        href: comEmpresa(`/admissoes/${a.id}`, selecionada),
      };
    }),
    ...solicitacoes.map((s) => {
      const criada = new Date(Date.UTC(s.criadoEm.getUTCFullYear(), s.criadoEm.getUTCMonth(), s.criadoEm.getUTCDate()));
      return {
        chave: `sol-${s.id}`,
        categoria: "solicitacao" as const,
        rotuloTipo: s.status === "NOVA" ? "Solicitação nova" : "Solicitação em andamento",
        titulo: s.titulo,
        descricao: `Aberta em ${formatarDataHora(s.criadoEm)} · prioridade ${s.prioridade.toLowerCase()}`,
        vencimento: somarDias(criada, PRAZO_DIAS_PRIORIDADE[s.prioridade]),
        empresa: s.empresa,
        href: comEmpresa(`/solicitacoes/${s.id}`, selecionada),
      };
    }),
  ];

  const visiveis = [...linhas, ...(incluirDerivados ? derivados.filter((d) => !categoria || d.categoria === categoria) : [])].sort(
    (a, b) => a.vencimento.getTime() - b.vencimento.getTime(),
  );

  const todasPendencias = [...pendentesTodos.map((p) => p.vencimento), ...derivados.map((d) => d.vencimento)];
  const vencidos = todasPendencias.filter((v) => v < dataHoje).length;
  const ate3 = todasPendencias.filter((v) => v >= dataHoje && v <= somarDias(dataHoje, 3)).length;
  const ate15 = todasPendencias.filter((v) => v > somarDias(dataHoje, 3) && v <= somarDias(dataHoje, 15)).length;

  const contagemCategoria = (c: CategoriaAlerta) =>
    pendentesTodos.filter((p) => CATEGORIA_DO_TIPO[p.tipo] === c).length + derivados.filter((d) => d.categoria === c).length;

  return (
    <>
      <CabecalhoPagina titulo="Alertas e prazos" descricao={nomeDoEscopo(escopo)} acoes={escopo.empresas.length > 0 && <Recalcular empresaId={escopo.empresaId} />} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Pendentes" icone={BellRing} valor={todasPendencias.length} detalhe="Alertas e pendências em aberto" />
        <Indicador titulo="Vencidos" icone={Siren} valor={vencidos} tom={vencidos ? "critico" : undefined} detalhe="Prazo já passou" />
        <Indicador titulo="Até 3 dias" icone={CalendarClock} valor={ate3} tom={ate3 ? "atencao" : undefined} detalhe="Vencem hoje ou nos próximos 3 dias" />
        <Indicador titulo="De 4 a 15 dias" icone={CalendarRange} valor={ate15} tom={ate15 ? "info" : undefined} detalhe="Para planejar" />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">Central de alertas</CardTitle>
            <p className="text-xs text-muted-foreground">Gerados a partir dos dados cadastrados. Alertas cuja condição deixa de existir são concluídos automaticamente.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmentos
              rotulo="Situação"
              ativo={status}
              link={(v) => comEmpresa("/alertas", selecionada, { status: v || undefined, categoria: categoria || undefined })}
              opcoes={[
                { valor: "", rotulo: "Pendentes" },
                { valor: "CONCLUIDO", rotulo: "Concluídos" },
                { valor: "IGNORADO", rotulo: "Ignorados" },
                { valor: "todos", rotulo: "Todos" },
              ]}
            />
            <FiltroSelect
              parametro="categoria"
              rotulo="Categoria"
              rotuloTodos="Todas as categorias"
              className="w-52"
              opcoes={CATEGORIAS_ALERTA.map((c) => ({ valor: c, rotulo: `${ROTULO_CATEGORIA_ALERTA[c]} (${contagemCategoria(c)})` }))}
            />
          </div>
        </CardHeader>
        {visiveis.length === 0 ? (
          <EstadoVazio
            icone={BellOff}
            titulo={status === "" ? "Nenhum alerta pendente" : "Nenhum alerta neste filtro"}
            descricao={status === "" ? "Use “Atualizar alertas” para recalcular a partir dos dados mais recentes." : undefined}
          />
        ) : (
          <ul className="divide-y">
            {visiveis.map((l) => {
              const d = diasEntre(dataHoje, l.vencimento);
              const pendente = !l.alerta || l.alerta.status === "PENDENTE";
              return (
                <li key={l.chave} className="flex flex-wrap items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-72">
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <StatusBadge tom="neutro">{ROTULO_CATEGORIA_ALERTA[l.categoria]}</StatusBadge>
                      <span>{l.rotuloTipo}</span>
                      {escopo.todas && (
                        <span className="inline-flex items-center gap-1">
                          <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: l.empresa.corAba }} />
                          {l.empresa.nomeFantasia}
                        </span>
                      )}
                    </div>
                    {l.href ? (
                      <Link href={l.href} className="group inline-flex items-center gap-1 text-sm font-medium hover:underline">
                        {l.titulo}
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                      </Link>
                    ) : (
                      <p className="text-sm font-medium">{l.titulo}</p>
                    )}
                    {l.descricao && <p className="text-xs text-muted-foreground">{l.descricao}</p>}
                    {l.alerta && l.alerta.status !== "PENDENTE" && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {ROTULO_STATUS_ALERTA[l.alerta.status]} {l.alerta.concluidoEm && `em ${formatarDataHora(l.alerta.concluidoEm)}`} · {l.alerta.concluidoPor ?? "automaticamente"}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge tom={pendente ? tomDoPrazo(d) : "neutro"}>
                      {formatarData(l.vencimento)}
                      {pendente && ` · ${textoPrazo(d)}`}
                    </StatusBadge>
                    {l.alerta ? (
                      <AcoesAlerta id={l.alerta.id} status={l.alerta.status} titulo={l.titulo} />
                    ) : (
                      <span className="text-xs text-muted-foreground">Resolva no módulo</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
