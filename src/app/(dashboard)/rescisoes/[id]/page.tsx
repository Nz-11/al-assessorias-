import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { diasEntre, formatarData, formatarMoeda, hoje, paraIso } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { um } from "@/lib/params";
import { cn } from "@/lib/utils";
import {
  avisoAplicavel,
  eRescisaoAberta,
  ETAPAS_RESCISAO_FLUXO,
  proximaEtapaRescisao,
  ROTULO_AVISO,
  ROTULO_ETAPA_RESCISAO,
  ROTULO_TIPO_RESCISAO,
  TOM_ETAPA_RESCISAO,
} from "@/lib/rescisoes";
import { statusStorage } from "@/lib/storage";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { HistoricoAuditoria } from "@/components/historico-auditoria";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EnviarDocumento } from "../../documentos/componentes";
import { AvancarRescisao, CancelarRescisao, ConcluirRescisao, InformarValor, RegistrarPagamento } from "./acoes";
import { AlterarRescisao, CorrigirDatasRescisao } from "./editar";

export const metadata: Metadata = { title: "Rescisão" };

export default async function Pagina({ params, searchParams }: PageProps<"/rescisoes/[id]">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { id } = await params;
  const sp = await searchParams;
  const r = await db.rescisao.findUnique({
    where: { id },
    include: {
      colaborador: { select: { id: true, nome: true, cargo: true, matricula: true, dataAdmissao: true, situacao: true } },
      empresa: { select: { nomeFantasia: true, corAba: true } },
    },
  });
  if (!r || !(await podeAcessarEmpresa(usuario, r.empresaId))) notFound();

  const empresaParam = um(sp.empresa) || r.empresaId;
  const dataHoje = hoje();
  const aberta = eRescisaoAberta(r.etapa);
  const inicioProcesso = r.dataAviso ?? r.criadoEm;
  const [docs, storage] = await Promise.all([
    db.documento.findMany({
      where: { colaboradorId: r.colaboradorId, tipo: { in: ["TRCT", "ASO"] }, criadoEm: { gte: new Date(inicioProcesso.getTime() - 30 * 86_400_000) } },
      select: { tipo: true, nome: true, criadoEm: true },
    }),
    statusStorage(),
  ]);
  const temTrct = docs.some((d) => d.tipo === "TRCT");
  const temAso = docs.some((d) => d.tipo === "ASO");
  const diasPrazo = diasEntre(dataHoje, r.prazoPagamento);
  const indice = (ETAPAS_RESCISAO_FLUXO as readonly string[]).indexOf(r.etapa);
  const proxima = proximaEtapaRescisao(r.etapa);

  const pendencias: { ok: boolean; texto: string; detalhe?: string }[] = [
    ...(avisoAplicavel(r.tipo) ? [{ ok: !!r.dataAviso, texto: "Aviso prévio comunicado", detalhe: r.dataAviso ? `${formatarData(r.dataAviso)} · ${ROTULO_AVISO[r.avisoPrevio].toLowerCase()} · ${r.diasAviso} dias` : undefined }] : []),
    { ok: indice >= 2, texto: "Cálculo conferido" },
    { ok: r.valorEstimado !== null, texto: "Valor líquido informado", detalhe: r.valorEstimado ? formatarMoeda(r.valorEstimado) : "Calculado na folha e informado aqui" },
    { ok: temAso, texto: "ASO demissional arquivado", detalhe: temAso ? undefined : "Envie em Documentos (tipo ASO)" },
    { ok: temTrct, texto: "TRCT arquivado", detalhe: temTrct ? undefined : "Envie em Documentos (tipo TRCT)" },
    { ok: !!r.pagoEm, texto: "Pagamento registrado", detalhe: r.pagoEm ? `${formatarData(r.pagoEm)}${r.pagoEm > r.prazoPagamento ? " · fora do prazo" : ""}` : `Prazo: ${formatarData(r.prazoPagamento)}` },
  ];

  const bloqueioAvanco = proxima === "AGUARDANDO_PAGAMENTO" && r.valorEstimado === null ? "Informe o valor líquido antes de liberar para pagamento" : undefined;

  return (
    <>
      <Link href={comEmpresa("/rescisoes", empresaParam)} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Rescisões
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            {r.colaborador.nome}
            <StatusBadge tom={TOM_ETAPA_RESCISAO[r.etapa]}>{ROTULO_ETAPA_RESCISAO[r.etapa]}</StatusBadge>
          </span>
        }
        descricao={
          <span className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: r.empresa.corAba }} />
            {r.empresa.nomeFantasia} · {ROTULO_TIPO_RESCISAO[r.tipo]} ·{" "}
            <Link href={comEmpresa(`/colaboradores/${r.colaborador.id}`, empresaParam)} className="hover:underline">
              ver cadastro
            </Link>
          </span>
        }
        acoes={
          aberta && (
            <>
              {r.etapa === "AGUARDANDO_PAGAMENTO" && !r.pagoEm && <RegistrarPagamento id={r.id} hojeIso={paraIso(dataHoje)} />}
              {r.etapa === "AGUARDANDO_PAGAMENTO" ? (
                <ConcluirRescisao id={r.id} nome={r.colaborador.nome} bloqueio={!r.pagoEm ? "Registre o pagamento antes de concluir" : r.ultimoDia > dataHoje ? `O contrato vai até ${formatarData(r.ultimoDia)}` : undefined} />
              ) : (
                proxima && <AvancarRescisao id={r.id} rotulo={`Avançar para ${ROTULO_ETAPA_RESCISAO[proxima].toLowerCase()}`} bloqueio={bloqueioAvanco} />
              )}
              {!r.pagoEm && <CancelarRescisao id={r.id} nome={r.colaborador.nome} />}
            </>
          )
        }
      />

      {aberta && !r.pagoEm && diasPrazo < 0 && (
        <div className="mb-4 rounded-lg border border-critico/30 bg-critico-bg px-4 py-3 text-sm text-critico">
          O prazo de pagamento venceu em {formatarData(r.prazoPagamento)} (há {-diasPrazo} dias). Atraso sujeita a empresa à multa do art. 477, §8º, da CLT.
        </div>
      )}

      {r.etapa !== "CANCELADA" && (
        <ol className="mb-6 grid gap-2 sm:grid-cols-5" aria-label="Etapas do desligamento">
          {ETAPAS_RESCISAO_FLUXO.map((e, i) => {
            const feita = i < indice || r.etapa === "HOMOLOGADA";
            const atual = e === r.etapa && aberta;
            return (
              <li key={e} aria-current={atual ? "step" : undefined} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", atual && "border-primary bg-primary/5 font-medium", feita && "text-muted-foreground")}>
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-xs", feita && "border-ok bg-ok text-white", atual && "border-primary text-primary")}>
                  {feita ? <Check className="size-3" /> : i + 1}
                </span>
                {ROTULO_ETAPA_RESCISAO[e]}
              </li>
            );
          })}
        </ol>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-base">Pendências e documentação</CardTitle>
              <div className="flex flex-wrap gap-2">
                {aberta && !r.pagoEm && <InformarValor id={r.id} atual={r.valorEstimado ? Number(r.valorEstimado).toFixed(2).replace(".", ",") : ""} />}
                {aberta && (
                  <EnviarDocumento
                    empresas={[{ id: r.empresaId, nome: r.empresa.nomeFantasia }]}
                    colaboradores={[{ id: r.colaborador.id, nome: r.colaborador.nome, empresaId: r.empresaId }]}
                    empresaPadrao={r.empresaId}
                    colaboradorPadrao={r.colaborador.id}
                    indisponivel={storage.ativo ? undefined : storage.motivo}
                    rotulo="Enviar documento"
                    variante="outline"
                  />
                )}
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {pendencias.map((p) => (
                  <li key={p.texto} className="flex items-start gap-2.5 text-sm">
                    {p.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" /> : aberta ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-atencao" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                    <span>
                      {p.texto}
                      {p.detalhe && <span className="block text-xs text-muted-foreground">{p.detalhe}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {!storage.ativo && <p className="mt-4 text-xs text-muted-foreground">O envio de arquivos está desativado: {storage.motivo}</p>}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Dados do desligamento</CardTitle>
              {r.etapa !== "CANCELADA" && (
                <div className="flex flex-wrap gap-2">
                  {aberta && !r.pagoEm && (
                    <AlterarRescisao
                      emExperiencia={r.colaborador.situacao === "EXPERIENCIA"}
                      atual={{
                        id: r.id,
                        tipo: r.tipo,
                        avisoPrevio: r.avisoPrevio,
                        dataAviso: paraIso(r.dataAviso),
                        diasAviso: r.diasAviso,
                        ultimoDia: paraIso(r.ultimoDia),
                        observacao: r.observacao ?? "",
                      }}
                    />
                  )}
                  <CorrigirDatasRescisao
                    id={r.id}
                    atual={{ dataAviso: paraIso(r.dataAviso), ultimoDia: paraIso(r.ultimoDia), pagoEm: paraIso(r.pagoEm) }}
                    temAviso={avisoAplicavel(r.tipo)}
                    temPagamento={!!r.pagoEm}
                    concluida={r.etapa === "HOMOLOGADA"}
                    hojeIso={paraIso(dataHoje)}
                  />
                </div>
              )}
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <Item rotulo="Admissão">{formatarData(r.colaborador.dataAdmissao)}</Item>
                <Item rotulo="Último dia">{formatarData(r.ultimoDia)}</Item>
                <Item rotulo="Aviso prévio">{ROTULO_AVISO[r.avisoPrevio]}</Item>
                <Item rotulo="Data do aviso">{r.dataAviso ? `${formatarData(r.dataAviso)}${r.diasAviso ? ` · ${r.diasAviso} dias` : ""}` : null}</Item>
                <Item rotulo="Prazo de pagamento">{formatarData(r.prazoPagamento)}</Item>
                <Item rotulo="Pago em">{r.pagoEm ? formatarData(r.pagoEm) : null}</Item>
                <Item rotulo="Cargo">{r.colaborador.cargo}</Item>
                <Item rotulo="Matrícula">{r.colaborador.matricula}</Item>
                {r.observacao && (
                  <div className="col-span-2">
                    <Item rotulo="Observação">{r.observacao}</Item>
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
              <HistoricoAuditoria entidade="Rescisao" entidadeId={r.id} rotulos={ROTULO_ETAPA_RESCISAO} />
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
