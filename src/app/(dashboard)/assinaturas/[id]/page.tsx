import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarDataHora } from "@/lib/datas";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { ROTULO_STATUS_ASSINATURA, TEXTO_ACEITE, TOM_STATUS_ASSINATURA } from "@/lib/assinaturas";
import { ROTULO_TIPO_DOCUMENTO } from "@/lib/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BotaoImprimir } from "../componentes";

export const metadata: Metadata = { title: "Comprovante de assinatura" };

/** Comprovante: visível ao próprio signatário e à equipe com acesso à empresa. */
export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE", "COLABORADOR");
  const { id } = await params;
  let a;
  try {
    a = await db.assinaturaDocumento.findUnique({
      where: { id },
      include: {
        signatario: { select: { id: true, nome: true, email: true, perfil: true } },
        solicitadoPor: { select: { nome: true } },
        documento: { select: { nome: true, tipo: true, empresaId: true, empresa: { select: { nomeFantasia: true } }, colaborador: { select: { nome: true } } } },
      },
    });
  } catch {
    notFound();
  }
  if (!a) notFound();
  const permitido = a.signatario.id === usuario.id || (eEquipe(usuario) && (await podeAcessarEmpresa(usuario, a.documento.empresaId)));
  if (!permitido) notFound();

  return (
    <>
      <Link href="/assinaturas" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="size-4" /> Assinaturas
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            Comprovante de assinatura
            <StatusBadge tom={TOM_STATUS_ASSINATURA[a.status]}>{ROTULO_STATUS_ASSINATURA[a.status]}</StatusBadge>
          </span>
        }
        descricao={a.documento.nome}
        acoes={<span className="print:hidden"><BotaoImprimir /></span>}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Documento</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Item rotulo="Nome">{a.documento.nome}</Item>
              <Item rotulo="Tipo">{ROTULO_TIPO_DOCUMENTO[a.documento.tipo]}</Item>
              <Item rotulo="Empresa">{a.documento.empresa.nomeFantasia}</Item>
              {a.documento.colaborador && <Item rotulo="Colaborador">{a.documento.colaborador.nome}</Item>}
              <Item rotulo="SHA-256 no pedido">
                <code className="break-all text-xs">{a.hashSolicitado}</code>
              </Item>
              {a.hashAssinado && (
                <Item rotulo="SHA-256 na assinatura">
                  <code className="break-all text-xs">{a.hashAssinado}</code>
                  <span className="mt-1 block text-xs text-muted-foreground">{a.hashAssinado === a.hashSolicitado ? "Confere: o arquivo assinado é o mesmo do pedido." : "Diferente do pedido."}</span>
                </Item>
              )}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assinatura</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Item rotulo="Signatário">
                {a.signatario.nome} ({ROTULO_PERFIL[a.signatario.perfil]}) · {a.signatario.email}
              </Item>
              <Item rotulo="Pedido">
                {formatarDataHora(a.solicitadoEm)}
                {a.solicitadoPor ? ` por ${a.solicitadoPor.nome}` : ""}
                {a.prazo ? ` · prazo ${formatarData(a.prazo)}` : ""}
              </Item>
              <Item rotulo={a.status === "ASSINADO" ? "Assinado em" : "Respondido em"}>{a.respondidoEm ? formatarDataHora(a.respondidoEm) : "—"}</Item>
              {a.status === "ASSINADO" && (
                <>
                  <Item rotulo="Autenticação">Login e senha pessoais do signatário</Item>
                  <Item rotulo="IP">{a.ip ?? "—"}</Item>
                  <Item rotulo="Navegador">
                    <span className="break-all text-xs">{a.navegador ?? "—"}</span>
                  </Item>
                  <Item rotulo="Declaração aceita">{TEXTO_ACEITE}</Item>
                </>
              )}
              {a.motivoRecusa && <Item rotulo="Motivo">{a.motivoRecusa}</Item>}
            </dl>
          </CardContent>
        </Card>
      </div>
      <p className="mt-6 text-xs text-muted-foreground">
        Assinatura eletrônica simples (Lei 14.063/2020, art. 4º, I), registrada pelo sistema da AL Assessorias. Horários no fuso de Brasília.
      </p>
    </>
  );
}

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd>{children}</dd>
    </div>
  );
}
