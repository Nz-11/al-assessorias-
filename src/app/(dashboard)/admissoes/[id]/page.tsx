import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, UserRound } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarData, formatarDataHora, formatarMoeda, hoje, paraIso } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { um } from "@/lib/params";
import { cn } from "@/lib/utils";
import { ETAPAS_ABERTAS, ETAPAS_FLUXO, eAberta, proximaEtapa, ROTULO_ETAPA_ADMISSAO, TOM_ETAPA_ADMISSAO } from "@/lib/admissoes";
import { formatarCpf } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { HistoricoAuditoria } from "@/components/historico-auditoria";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAdmissao } from "../form-admissao";
import { AvancarEtapa, CancelarAdmissao, ChecklistEtapa, ConcluirAdmissao, IncluirItem } from "./painel-admissao";

export const metadata: Metadata = { title: "Admissão" };

export default async function Pagina({ params, searchParams }: PageProps<"/admissoes/[id]">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { id } = await params;
  const sp = await searchParams;
  const a = await db.admissao.findUnique({
    where: { id },
    include: {
      empresa: { select: { nomeFantasia: true, corAba: true, jornadaPadrao: true, jornadaSemanalMin: true } },
      checklist: { orderBy: { id: "asc" }, include: { feitoPor: { select: { nome: true } } } },
      colaborador: { select: { id: true, nome: true, matricula: true } },
    },
  });
  if (!a || !(await podeAcessarEmpresa(usuario, a.empresaId))) notFound();

  const empresaParam = um(sp.empresa) || a.empresaId;
  const aberta = eAberta(a.etapa);
  const dataHoje = hoje();
  const dias = diasEntre(dataHoje, a.dataPrevista);
  const indiceAtual = (ETAPAS_FLUXO as readonly string[]).indexOf(a.etapa);
  const pendentesEtapa = a.checklist.filter((i) => i.etapa === a.etapa && !i.feito).length;
  const pendentesTotal = a.checklist.filter((i) => !i.feito).length;
  const proxima = proximaEtapa(a.etapa);

  return (
    <>
      <Link href={comEmpresa("/admissoes", empresaParam)} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Admissões
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            {a.nome}
            <StatusBadge tom={TOM_ETAPA_ADMISSAO[a.etapa]}>{ROTULO_ETAPA_ADMISSAO[a.etapa]}</StatusBadge>
          </span>
        }
        descricao={
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: a.empresa.corAba }} />
            {a.empresa.nomeFantasia} · {a.cargo}
          </span>
        }
        acoes={
          aberta ? (
            <>
              <FormAdmissao
                empresas={[{ id: a.empresaId, nome: a.empresa.nomeFantasia, jornadaPadrao: a.empresa.jornadaPadrao }]}
                empresaPadrao={a.empresaId}
                hojeIso={paraIso(dataHoje)}
                empresaParam={empresaParam}
                admissao={{
                  id: a.id,
                  empresaId: a.empresaId,
                  nome: a.nome,
                  cpf: formatarCpf(a.cpf),
                  cargo: a.cargo,
                  salario: Number(a.salario).toFixed(2).replace(".", ","),
                  dataPrevista: paraIso(a.dataPrevista),
                  jornada: a.jornada,
                }}
              />
              <CancelarAdmissao id={a.id} nome={a.nome} />
            </>
          ) : (
            a.colaborador && (
              <Button asChild>
                <Link href={comEmpresa(`/colaboradores/${a.colaborador.id}`, empresaParam)}>
                  <UserRound /> Ver colaborador
                </Link>
              </Button>
            )
          )
        }
      />

      {aberta && dias < 0 && (
        <div className="mb-4 rounded-lg border border-critico/30 bg-critico-bg px-4 py-3 text-sm text-critico">
          O início previsto ({formatarData(a.dataPrevista)}) já passou. Atualize a data ou conclua a admissão — o eSocial (S-2200) deve ser enviado até o dia anterior ao início.
        </div>
      )}

      {/* Etapas */}
      {a.etapa !== "CANCELADA" && (
        <ol className="mb-6 grid gap-2 sm:grid-cols-4" aria-label="Etapas da admissão">
          {ETAPAS_FLUXO.map((e, i) => {
            const feita = i < indiceAtual || a.etapa === "CONCLUIDA";
            const atual = e === a.etapa && aberta;
            return (
              <li
                key={e}
                aria-current={atual ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                  atual && "border-primary bg-primary/5 font-medium",
                  feita && "text-muted-foreground",
                )}
              >
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-xs", feita && "border-ok bg-ok text-white", atual && "border-primary text-primary")}>
                  {feita ? <Check className="size-3" /> : i + 1}
                </span>
                {ROTULO_ETAPA_ADMISSAO[e]}
              </li>
            );
          })}
        </ol>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-base">Checklist da admissão</CardTitle>
              {aberta && (
                <div className="flex flex-wrap gap-2">
                  {proxima && proxima !== "CONCLUIDA" ? (
                    <AvancarEtapa id={a.id} rotuloProxima={ROTULO_ETAPA_ADMISSAO[proxima]} pendentes={pendentesEtapa} />
                  ) : (
                    <ConcluirAdmissao
                      id={a.id}
                      nome={a.nome}
                      dataPrevista={paraIso(a.dataPrevista)}
                      jornadaSemanalHoras={String(a.empresa.jornadaSemanalMin / 60).replace(".", ",")}
                      pendentes={pendentesTotal}
                      empresaParam={empresaParam}
                    />
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-6">
              {ETAPAS_ABERTAS.map((etapa) => {
                const itens = a.checklist.filter((i) => i.etapa === etapa);
                if (itens.length === 0) return null;
                const feitos = itens.filter((i) => i.feito).length;
                return (
                  <section key={etapa} className="space-y-3">
                    <h3 className={cn("flex items-center justify-between text-sm font-medium", etapa === a.etapa && aberta ? "text-foreground" : "text-muted-foreground")}>
                      {ROTULO_ETAPA_ADMISSAO[etapa]}
                      <span className="tabular text-xs font-normal">
                        {feitos}/{itens.length}
                      </span>
                    </h3>
                    <ChecklistEtapa
                      editavel={aberta}
                      itens={itens.map((i) => ({
                        id: i.id,
                        descricao: i.descricao,
                        feito: i.feito,
                        feitoInfo: i.feitoEm ? `${i.feitoPor?.nome ?? "—"} · ${formatarDataHora(i.feitoEm)}` : undefined,
                      }))}
                    />
                    {aberta && etapa === a.etapa && <IncluirItem admissaoId={a.id} />}
                  </section>
                );
              })}
              {aberta && pendentesEtapa > 0 && (
                <p className="text-xs text-muted-foreground">
                  {pendentesEtapa} {pendentesEtapa === 1 ? "item pendente" : "itens pendentes"} na etapa atual. A etapa só avança com todos concluídos.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dados do novo colaborador</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <Item rotulo="CPF">
                  <span className="tabular">{formatarCpf(a.cpf)}</span>
                </Item>
                <Item rotulo="Início previsto">
                  <span className="tabular">{formatarData(a.dataPrevista)}</span>
                </Item>
                <Item rotulo="Cargo">{a.cargo}</Item>
                <Item rotulo="Salário">
                  <span className="tabular">{formatarMoeda(a.salario)}</span>
                </Item>
                <div className="col-span-2">
                  <Item rotulo="Jornada">{a.jornada}</Item>
                </div>
                {a.colaborador && (
                  <div className="col-span-2">
                    <Item rotulo="Colaborador cadastrado">
                      {a.colaborador.nome}
                      {a.colaborador.matricula && ` · mat. ${a.colaborador.matricula}`}
                    </Item>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Histórico</CardTitle>
            </CardHeader>
            <CardContent>
              <HistoricoAuditoria entidade="Admissao" entidadeId={a.id} rotulos={ROTULO_ETAPA_ADMISSAO} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd>{children || "—"}</dd>
    </div>
  );
}
