import type { Metadata } from "next";
import Link from "next/link";
import { CheckCheck, Hourglass, Inbox, MessageSquare, MessagesSquare } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { eEquipe, exigirUsuario } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarDataHora, hoje } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { inicioDoMes, mesDeData } from "@/lib/periodo";
import { um, umDe } from "@/lib/params";
import {
  PRAZO_DIAS_PRIORIDADE,
  PRIORIDADES,
  ROTULO_PRIORIDADE,
  ROTULO_STATUS_SOLICITACAO,
  STATUS_SOLICITACAO_ABERTOS,
  TIPOS_SOLICITACAO,
  TOM_PRIORIDADE,
  TOM_STATUS_SOLICITACAO,
} from "@/lib/solicitacoes";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { BuscaUrl } from "@/components/busca-url";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader } from "@/components/ui/card";
import { NovaSolicitacao } from "./componentes";

export const metadata: Metadata = { title: "Solicitações" };

const FILTROS = ["", "NOVA", "EM_ANDAMENTO", "AGUARDANDO_CLIENTE", "CONCLUIDA", "REJEITADA", "todas"] as const;

export default async function Pagina({ searchParams }: PageProps<"/solicitacoes">) {
  const usuario = await exigirUsuario();
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const equipe = eEquipe(usuario);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const filtro = umDe(sp.status, FILTROS);
  const prioridade = umDe(sp.prioridade, PRIORIDADES);
  const tipo = umDe(sp.tipo, TIPOS_SOLICITACAO);
  const busca = um(sp.busca).trim();
  const dataHoje = hoje();

  // Colaborador: só as solicitações que ele mesmo abriu. Demais perfis: pela empresa.
  const colaborador = usuario.perfil === "COLABORADOR" ? usuario.colaborador : null;
  const base: Prisma.SolicitacaoWhereInput = colaborador
    ? { solicitanteId: usuario.id, empresaId: colaborador.empresaId }
    : usuario.perfil === "COLABORADOR"
      ? { id: { in: [] } }
      : whereEmpresa(escopo);
  const empresasDoAcesso = colaborador ? [colaborador.empresaId] : escopo.empresaIds;
  const where: Prisma.SolicitacaoWhereInput = { ...base };
  if (filtro === "") where.status = { in: [...STATUS_SOLICITACAO_ABERTOS] };
  else if (filtro === "REJEITADA") where.status = { notIn: [...STATUS_SOLICITACAO_ABERTOS, "CONCLUIDA"] };
  else if (filtro !== "todas") where.status = filtro;
  if (prioridade) where.prioridade = prioridade;
  if (tipo) where.tipo = tipo;
  if (busca) where.OR = [{ titulo: { contains: busca, mode: "insensitive" } }, { descricao: { contains: busca, mode: "insensitive" } }];

  const [solicitacoes, contagens, concluidasMes, empresasAtivas] = await Promise.all([
    db.solicitacao.findMany({
      where,
      orderBy: [{ atualizadoEm: "desc" }],
      take: 200,
      include: {
        empresa: { select: { nomeFantasia: true, corAba: true } },
        solicitante: { select: { nome: true } },
        responsavel: { select: { nome: true } },
        _count: { select: { comentarios: equipe ? true : { where: { interno: false } } } },
      },
    }),
    db.solicitacao.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    db.solicitacao.findMany({
      where: { ...base, status: "CONCLUIDA", atualizadoEm: { gte: inicioDoMes(mesDeData(dataHoje)) } },
      select: { criadoEm: true, atualizadoEm: true },
    }),
    db.empresa.findMany({ where: { id: { in: empresasDoAcesso }, ativa: true }, select: { id: true, nomeFantasia: true }, orderBy: { nomeFantasia: "asc" } }),
  ]);
  const conta = Object.fromEntries(contagens.map((c) => [c.status, c._count._all])) as Record<string, number>;
  const abertas = STATUS_SOLICITACAO_ABERTOS.reduce((s, x) => s + (conta[x] ?? 0), 0);
  const total = contagens.reduce((s, c) => s + c._count._all, 0);
  const mediaDias = concluidasMes.length ? concluidasMes.reduce((s, c) => s + (c.atualizadoEm.getTime() - c.criadoEm.getTime()) / 86_400_000, 0) / concluidasMes.length : null;

  const link = (extras: Record<string, string | undefined>) =>
    comEmpresa("/solicitacoes", selecionada, { status: filtro || undefined, prioridade: prioridade || undefined, tipo: tipo || undefined, busca: busca || undefined, ...extras });

  return (
    <>
      <CabecalhoPagina
        titulo={colaborador ? "Minhas solicitações" : "Solicitações"}
        descricao={colaborador ? "Pedidos que você enviou ao Departamento Pessoal" : nomeDoEscopo(escopo)}
        acoes={empresasAtivas.length > 0 && <NovaSolicitacao key={selecionada ?? "-"} empresas={empresasAtivas.map((e) => ({ id: e.id, nome: e.nomeFantasia }))} empresaPadrao={colaborador ? colaborador.empresaId : escopo.empresaId} empresaParam={selecionada} />}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Novas" icone={Inbox} valor={conta.NOVA ?? 0} tom={conta.NOVA ? "atencao" : undefined} detalhe={equipe ? "Aguardando aprovação da equipe" : "Aguardando a equipe"} />
        <Indicador titulo="Em andamento" icone={MessagesSquare} valor={conta.EM_ANDAMENTO ?? 0} tom="info" detalhe="Em atendimento" />
        <Indicador titulo="Aguardando cliente" icone={Hourglass} valor={conta.AGUARDANDO_CLIENTE ?? 0} detalhe={equipe ? "Dependem de resposta do cliente" : "Precisam da sua resposta"} />
        <Indicador
          titulo="Concluídas no mês"
          icone={CheckCheck}
          valor={concluidasMes.length}
          tom="ok"
          detalhe={mediaDias === null ? "Sem conclusões no mês" : `Tempo médio: ${mediaDias < 1 ? "menos de 1 dia" : `${mediaDias.toFixed(1).replace(".", ",")} dias`}`}
        />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <div className="flex flex-wrap items-center gap-2">
            <BuscaUrl placeholder="Assunto ou descrição" rotulo="Buscar solicitação" />
            <FiltroSelect parametro="tipo" rotulo="Tipo" rotuloTodos="Todos os tipos" className="w-48" opcoes={TIPOS_SOLICITACAO.map((t) => ({ valor: t, rotulo: t }))} />
            <FiltroSelect parametro="prioridade" rotulo="Prioridade" rotuloTodos="Todas as prioridades" className="w-48" opcoes={PRIORIDADES.map((p) => ({ valor: p, rotulo: ROTULO_PRIORIDADE[p] }))} />
          </div>
          <Segmentos
            rotulo="Situação"
            ativo={filtro}
            link={(v) => link({ status: v || undefined })}
            opcoes={[
              { valor: "", rotulo: "Em aberto", contagem: abertas },
              ...STATUS_SOLICITACAO_ABERTOS.map((s) => ({ valor: s, rotulo: ROTULO_STATUS_SOLICITACAO[s], contagem: conta[s] ?? 0 })),
              { valor: "CONCLUIDA", rotulo: "Concluídas", contagem: conta.CONCLUIDA ?? 0 },
              { valor: "REJEITADA", rotulo: "Rejeitadas", contagem: total - abertas - (conta.CONCLUIDA ?? 0) },
              { valor: "todas", rotulo: "Todas", contagem: total },
            ]}
          />
        </CardHeader>
        {solicitacoes.length === 0 ? (
          <EstadoVazio
            icone={MessageSquare}
            titulo={total === 0 ? "Nenhuma solicitação registrada" : "Nenhuma solicitação com esses filtros"}
            descricao={total === 0 ? "Registre pedidos ao DP pelo botão Nova solicitação." : "Ajuste os filtros acima."}
          />
        ) : (
          <ul className="divide-y">
            {solicitacoes.map((s) => {
              const aberta = (STATUS_SOLICITACAO_ABERTOS as readonly string[]).includes(s.status);
              const idade = diasEntre(new Date(Date.UTC(s.criadoEm.getUTCFullYear(), s.criadoEm.getUTCMonth(), s.criadoEm.getUTCDate())), dataHoje);
              const atrasada = aberta && s.status !== "AGUARDANDO_CLIENTE" && idade > PRAZO_DIAS_PRIORIDADE[s.prioridade];
              return (
                <li key={s.id} className="relative flex flex-wrap items-start gap-3 px-4 py-3 hover:bg-muted/40">
                  <div className="min-w-0 flex-1 basis-72">
                    <Link href={comEmpresa(`/solicitacoes/${s.id}`, selecionada)} className="text-sm font-medium after:absolute after:inset-0 hover:underline">
                      {s.titulo}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {s.tipo} · {s.solicitante.nome} · {formatarDataHora(s.criadoEm)}
                      {escopo.todas && ` · ${s.empresa.nomeFantasia}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {s.responsavel ? `Responsável: ${s.responsavel.nome}` : "Sem responsável"} · {s._count.comentarios} {s._count.comentarios === 1 ? "mensagem" : "mensagens"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tom={TOM_PRIORIDADE[s.prioridade]}>{ROTULO_PRIORIDADE[s.prioridade]}</StatusBadge>
                    <StatusBadge tom={TOM_STATUS_SOLICITACAO[s.status]}>{ROTULO_STATUS_SOLICITACAO[s.status]}</StatusBadge>
                    {atrasada && <StatusBadge tom="critico">Fora do prazo</StatusBadge>}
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
