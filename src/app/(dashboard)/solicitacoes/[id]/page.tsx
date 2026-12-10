import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Lock } from "lucide-react";
import { eEquipe, exigirUsuario } from "@/lib/sessao";
import { podeVerSolicitacao } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarDataHora } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { um } from "@/lib/params";
import { cn } from "@/lib/utils";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { formatarTamanho, ROTULO_TIPO_DOCUMENTO } from "@/lib/documentos";
import { statusStorage } from "@/lib/storage";
import { ROTULO_PRIORIDADE, ROTULO_STATUS_SOLICITACAO, TOM_PRIORIDADE, TOM_STATUS_SOLICITACAO } from "@/lib/solicitacoes";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EnviarDocumento } from "../../documentos/componentes";
import { AcoesStatus, FormComentario, SeletorResponsavel } from "../componentes";

export const metadata: Metadata = { title: "Solicitação" };

export default async function Pagina({ params, searchParams }: PageProps<"/solicitacoes/[id]">) {
  const usuario = await exigirUsuario();
  const { id } = await params;
  const sp = await searchParams;
  const equipe = eEquipe(usuario);
  const s = await db.solicitacao.findUnique({
    where: { id },
    include: {
      empresa: { select: { nomeFantasia: true, corAba: true } },
      solicitante: { select: { nome: true, perfil: true } },
      responsavel: { select: { id: true, nome: true } },
      comentarios: {
        where: equipe ? {} : { interno: false },
        orderBy: { criadoEm: "asc" },
        include: { autor: { select: { nome: true, perfil: true } } },
      },
      anexos: { select: { id: true, nome: true, tipo: true, tamanhoBytes: true, criadoEm: true }, orderBy: { criadoEm: "asc" } },
    },
  });
  if (!s || !(await podeVerSolicitacao(usuario, s))) notFound();
  // O envio de anexos confere a empresa; o colaborador não tem acesso por empresa.
  const podeAnexar = usuario.perfil !== "COLABORADOR";

  const empresaParam = um(sp.empresa) || s.empresaId;
  const [storage, equipeDaEmpresa] = await Promise.all([
    statusStorage(),
    equipe
      ? db.usuario.findMany({
          where: { ativo: true, OR: [{ perfil: "ADMIN" }, { perfil: "ANALISTA", empresas: { some: { empresaId: s.empresaId } } }] },
          select: { id: true, nome: true },
          orderBy: { nome: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const rejeitada = s.status === "REJEITADA";
  const aguardandoCliente = s.status === "AGUARDANDO_CLIENTE";

  return (
    <>
      <Link href={comEmpresa("/solicitacoes", empresaParam)} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Solicitações
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            {s.titulo}
            <StatusBadge tom={TOM_STATUS_SOLICITACAO[s.status]}>{ROTULO_STATUS_SOLICITACAO[s.status]}</StatusBadge>
          </span>
        }
        descricao={
          <span className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: s.empresa.corAba }} />
            {s.empresa.nomeFantasia} · {s.tipo}
          </span>
        }
        acoes={equipe && <AcoesStatus id={s.id} status={s.status} />}
      />

      {!equipe && aguardandoCliente && (
        <div className="mb-4 rounded-lg border border-atencao/30 bg-atencao-bg px-4 py-3 text-sm text-atencao">A equipe precisa de uma informação sua. Responda abaixo para retomar o atendimento.</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Histórico de atendimento</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 py-4">
            <article className="rounded-lg border bg-muted/30 p-3">
              <p className="mb-1 text-xs text-muted-foreground">
                {s.solicitante.nome} ({ROTULO_PERFIL[s.solicitante.perfil]}) · {formatarDataHora(s.criadoEm)} · abertura
              </p>
              <p className="text-sm whitespace-pre-wrap">{s.descricao}</p>
            </article>
            {s.comentarios.map((c) => {
              const sistema = c.texto.startsWith("Situação: ");
              return (
                <article key={c.id} className={cn("rounded-lg border p-3", c.interno && "border-dashed border-atencao/40 bg-atencao-bg/40", sistema && "border-none bg-transparent px-0 py-1")}>
                  <p className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {c.interno && <Lock className="size-3" />}
                    {c.autor.nome} ({ROTULO_PERFIL[c.autor.perfil]}) · {formatarDataHora(c.criadoEm)}
                    {c.interno && " · nota interna"}
                  </p>
                  <p className={cn("text-sm whitespace-pre-wrap", sistema && "text-muted-foreground")}>{c.texto}</p>
                </article>
              );
            })}
          </CardContent>
          <div className="border-t p-4">
            {rejeitada ? (
              <p className="text-sm text-muted-foreground">Solicitação rejeitada. Abra uma nova solicitação se precisar.</p>
            ) : (
              <FormComentario solicitacaoId={s.id} equipe={equipe} dica={!equipe && aguardandoCliente ? "Responda à equipe" : undefined} />
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Detalhes</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm">
                <Item rotulo="Prioridade">
                  <StatusBadge tom={TOM_PRIORIDADE[s.prioridade]}>{ROTULO_PRIORIDADE[s.prioridade]}</StatusBadge>
                </Item>
                <Item rotulo="Solicitante">{s.solicitante.nome}</Item>
                <Item rotulo="Aberta em">{formatarDataHora(s.criadoEm)}</Item>
                <Item rotulo="Última atualização">{formatarDataHora(s.atualizadoEm)}</Item>
                <Item rotulo="Responsável">
                  {equipe ? <SeletorResponsavel id={s.id} atual={s.responsavel?.id ?? ""} opcoes={equipeDaEmpresa} /> : (s.responsavel?.nome ?? "A definir")}
                </Item>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Anexos</CardTitle>
              {!rejeitada && podeAnexar && (
                <EnviarDocumento
                  empresas={[{ id: s.empresaId, nome: s.empresa.nomeFantasia }]}
                  colaboradores={[]}
                  empresaPadrao={s.empresaId}
                  solicitacaoId={s.id}
                  indisponivel={storage.ativo ? undefined : storage.motivo}
                  rotulo="Anexar"
                  variante="outline"
                />
              )}
            </CardHeader>
            <CardContent>
              {s.anexos.length === 0 ? (
                <p className="text-sm text-muted-foreground">{storage.ativo ? "Nenhum anexo." : "Nenhum anexo. O envio de arquivos aguarda a configuração do armazenamento."}</p>
              ) : (
                <ul className="space-y-2">
                  {s.anexos.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate">{a.nome}</span>
                        <span className="text-xs text-muted-foreground">
                          {ROTULO_TIPO_DOCUMENTO[a.tipo]} · {formatarTamanho(a.tamanhoBytes)}
                        </span>
                      </span>
                      {storage.ativo && (
                        <Button size="icon-sm" variant="ghost" asChild>
                          <a href={`/api/documentos/${a.id}`} target="_blank" rel="noopener" aria-label={`Baixar ${a.nome}`}>
                            <Download />
                          </a>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd>{children}</dd>
    </div>
  );
}
