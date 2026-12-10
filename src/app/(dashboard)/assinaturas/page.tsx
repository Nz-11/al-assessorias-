import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseZap, FileCheck2, FileClock, FileSignature, FileX2 } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarDataHora, hoje } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { umDe } from "@/lib/params";
import { ROTULO_STATUS_ASSINATURA, STATUS_ASSINATURA, TOM_STATUS_ASSINATURA } from "@/lib/assinaturas";
import { ROTULO_TIPO_DOCUMENTO } from "@/lib/documentos";
import { statusStorage } from "@/lib/storage";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { Aviso, EstadoVazio } from "@/components/estado-vazio";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { AssinarDocumento, CancelarPedido, RecusarAssinatura } from "./componentes";

export const metadata: Metadata = { title: "Assinaturas" };

const SELECAO = {
  id: true,
  status: true,
  mensagem: true,
  prazo: true,
  solicitadoEm: true,
  respondidoEm: true,
  motivoRecusa: true,
  signatario: { select: { nome: true, perfil: true } },
  documento: { select: { id: true, nome: true, tipo: true, empresa: { select: { nomeFantasia: true } }, colaborador: { select: { nome: true } } } },
} satisfies Prisma.AssinaturaDocumentoSelect;

/**
 * Signatários (cliente e colaborador): os pedidos endereçados a eles.
 * Equipe: todos os pedidos das empresas do acesso, para acompanhar.
 */
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE", "COLABORADOR");
  const sp = await searchParams;
  const equipe = eEquipe(usuario);
  const escopo = equipe ? await resolverEscopo(usuario, sp.empresa) : null;
  const filtro = umDe(sp.status, STATUS_ASSINATURA, "PENDENTE") || "PENDENTE";
  const dataHoje = hoje();

  const base: Prisma.AssinaturaDocumentoWhereInput = equipe ? { documento: { empresaId: { in: escopo!.empresaIds } } } : { signatarioId: usuario.id };

  let pedidos, contagens;
  try {
    [pedidos, contagens] = await Promise.all([
      db.assinaturaDocumento.findMany({ where: { ...base, status: filtro }, orderBy: { solicitadoEm: "desc" }, take: 200, select: SELECAO }),
      db.assinaturaDocumento.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    ]);
  } catch (e) {
    console.error("[assinaturas]", e);
    return (
      <>
        <CabecalhoPagina titulo="Assinaturas" />
        <Aviso icone={DatabaseZap} titulo="Assinaturas ainda não está disponível">
          {equipe ? "Aplique no banco a migration 20261212000000_assinatura_documentos para começar a pedir assinaturas." : "Esta área está sendo preparada pela AL Assessorias."}
        </Aviso>
      </>
    );
  }
  const storage = await statusStorage();
  const conta = Object.fromEntries(contagens.map((c) => [c.status, c._count._all])) as Record<string, number>;
  const selecionada = escopo ? (escopo.todas ? TODAS : escopo.empresaId) : null;
  const link = (status: string) => (equipe ? comEmpresa("/assinaturas", selecionada, { status: status === "PENDENTE" ? undefined : status }) : `/assinaturas${status === "PENDENTE" ? "" : `?status=${status}`}`);

  return (
    <>
      <CabecalhoPagina
        titulo="Assinaturas"
        descricao={equipe ? `${nomeDoEscopo(escopo!)} · pedidos de assinatura de documentos` : "Documentos enviados para você assinar"}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Indicador titulo={equipe ? "Aguardando assinatura" : "Para assinar"} icone={FileClock} valor={conta.PENDENTE ?? 0} tom={conta.PENDENTE ? "atencao" : undefined} />
        <Indicador titulo="Assinados" icone={FileCheck2} valor={conta.ASSINADO ?? 0} tom="ok" />
        <Indicador titulo="Recusados" icone={FileX2} valor={conta.RECUSADO ?? 0} tom={conta.RECUSADO ? "critico" : undefined} />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <CardTitle className="sr-only">Pedidos</CardTitle>
          <Segmentos
            rotulo="Situação"
            ativo={filtro}
            link={link}
            opcoes={STATUS_ASSINATURA.map((s) => ({ valor: s, rotulo: s === "PENDENTE" && !equipe ? "Para assinar" : ROTULO_STATUS_ASSINATURA[s], contagem: conta[s] ?? 0 }))}
          />
        </CardHeader>
        {pedidos.length === 0 ? (
          <EstadoVazio
            icone={FileSignature}
            titulo={filtro === "PENDENTE" ? (equipe ? "Nenhum pedido aguardando assinatura" : "Nada para assinar") : "Nenhum pedido nesta situação"}
            descricao={equipe ? "Peça assinaturas em Documentos, pelo ícone de assinatura de cada arquivo." : "Quando a AL Assessorias enviar um documento para você assinar, ele aparece aqui."}
          />
        ) : (
          <ul className="divide-y">
            {pedidos.map((p) => {
              const atrasado = p.status === "PENDENTE" && p.prazo && p.prazo < dataHoje;
              return (
                <li key={p.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-72">
                    <p className="text-sm font-medium">{p.documento.nome}</p>
                    <p className="text-xs text-muted-foreground">
                      {ROTULO_TIPO_DOCUMENTO[p.documento.tipo]}
                      {p.documento.colaborador ? ` · ${p.documento.colaborador.nome}` : ""}
                      {equipe ? ` · ${p.documento.empresa.nomeFantasia} · signatário: ${p.signatario.nome}` : ""} · pedido em {formatarData(p.solicitadoEm)}
                      {p.prazo ? ` · prazo ${formatarData(p.prazo)}` : ""}
                    </p>
                    {p.mensagem && <p className="mt-1 text-xs text-muted-foreground">“{p.mensagem}”</p>}
                    {p.respondidoEm && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {ROTULO_STATUS_ASSINATURA[p.status]} em {formatarDataHora(p.respondidoEm)}
                        {p.motivoRecusa ? ` · motivo: ${p.motivoRecusa}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tom={TOM_STATUS_ASSINATURA[p.status]}>{ROTULO_STATUS_ASSINATURA[p.status]}</StatusBadge>
                    {atrasado && <StatusBadge tom="critico">Prazo vencido</StatusBadge>}
                    {!equipe && p.status === "PENDENTE" && (
                      <>
                        <AssinarDocumento id={p.id} documento={p.documento.nome} linkArquivo={storage.ativo ? `/api/documentos/${p.documento.id}` : null} />
                        <RecusarAssinatura id={p.id} documento={p.documento.nome} />
                      </>
                    )}
                    {equipe && p.status === "PENDENTE" && <CancelarPedido id={p.id} rotulo={`“${p.documento.nome}” para ${p.signatario.nome}.`} />}
                    {p.status !== "PENDENTE" && (
                      <Button size="sm" variant="ghost" asChild>
                        <Link href={`/assinaturas/${p.id}`}>Comprovante</Link>
                      </Button>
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
