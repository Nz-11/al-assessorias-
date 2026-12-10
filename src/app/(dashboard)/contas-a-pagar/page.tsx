import type { Metadata } from "next";
import { AlertTriangle, CalendarClock, CheckCheck, DatabaseZap, Receipt, Wallet } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarMoeda, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { um, umDe } from "@/lib/params";
import { cn } from "@/lib/utils";
import {
  ROTULO_CONDICAO,
  ROTULO_FORMA,
  ROTULO_SITUACAO_PARCELA,
  situacaoParcela,
  TOM_SITUACAO_PARCELA,
  type SituacaoParcela,
} from "@/lib/contas-pagar";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { BuscaUrl } from "@/components/busca-url";
import { Aviso, EstadoVazio } from "@/components/estado-vazio";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardHeader } from "@/components/ui/card";
import { CancelarNota, ImportarNotas, NovaNotaFornecedor, PagarParcela } from "./componentes";

export const metadata: Metadata = { title: "Contas a pagar" };

const FILTROS = ["", "vencidas", "pagas", "canceladas", "todas"] as const;

type SituacaoNota = "ABERTA" | "VENCIDA" | "PAGA" | "CANCELADA";

/** Notas de fornecedor da empresa. A equipe lança; o cliente consulta. */
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const equipe = eEquipe(usuario);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const filtro = umDe(sp.situacao, FILTROS);
  const busca = um(sp.busca).trim();
  const dataHoje = hoje();
  const em7 = somarDias(dataHoje, 7);
  const inicioMes = new Date(Date.UTC(dataHoje.getUTCFullYear(), dataHoje.getUTCMonth(), 1));

  const where: Prisma.NotaFornecedorWhereInput = { ...whereEmpresa(escopo) };
  if (busca) where.OR = [{ fornecedor: { contains: busca, mode: "insensitive" } }, { numero: { contains: busca } }];

  let linhas;
  try {
    linhas = await db.notaFornecedor.findMany({
      where,
      orderBy: { criadoEm: "desc" },
      take: 300,
      select: {
        id: true,
        fornecedor: true,
        numero: true,
        valorTotal: true,
        condicao: true,
        formaPagamento: true,
        situacao: true,
        observacao: true,
        criadoEm: true,
        empresa: { select: { nomeFantasia: true, corAba: true } },
        parcelas: {
          orderBy: { numero: "asc" },
          select: { id: true, numero: true, lancamento: { select: { id: true, valor: true, vencimento: true, pagamento: true, status: true } } },
        },
      },
    });
  } catch (e) {
    console.error("[contas-a-pagar]", e);
    return (
      <>
        <CabecalhoPagina titulo="Contas a pagar" descricao={nomeDoEscopo(escopo)} />
        <Aviso icone={DatabaseZap} titulo="Contas a pagar ainda não está disponível">
          {equipe ? "Aplique no banco a migration 20261211000000_notas_fornecedor para começar a lançar notas." : "Esta área está sendo preparada pela AL Assessorias."}
        </Aviso>
      </>
    );
  }

  const notas = linhas.map((n) => {
    const parcelas = n.parcelas.map((p) => ({
      id: p.id,
      numero: p.numero,
      lancamentoId: p.lancamento.id,
      valor: Number(p.lancamento.valor),
      vencimento: p.lancamento.vencimento,
      pagamento: p.lancamento.pagamento,
      status: p.lancamento.status,
      situacao: situacaoParcela(p.lancamento.status, p.lancamento.vencimento, dataHoje),
    }));
    const situacao: SituacaoNota =
      n.situacao === "CANCELADA"
        ? "CANCELADA"
        : parcelas.length > 0 && parcelas.every((p) => p.situacao === "PAGA" || p.situacao === "CANCELADA")
          ? "PAGA"
          : parcelas.some((p) => p.situacao === "VENCIDA")
            ? "VENCIDA"
            : "ABERTA";
    return { ...n, valorTotal: Number(n.valorTotal), parcelas, situacao };
  });

  // Indicadores: só notas ativas
  const ativas = notas.filter((n) => n.situacao !== "CANCELADA").flatMap((n) => n.parcelas);
  const soma = (l: typeof ativas) => l.reduce((s, p) => s + p.valor, 0);
  const abertas = ativas.filter((p) => p.situacao === "A_VENCER" || p.situacao === "VENCIDA");
  const vencidas = ativas.filter((p) => p.situacao === "VENCIDA");
  const proximas = ativas.filter((p) => p.situacao === "A_VENCER" && p.vencimento <= em7);
  const pagasMes = ativas.filter((p) => p.situacao === "PAGA" && p.pagamento && p.pagamento >= inicioMes);

  const conta: Record<(typeof FILTROS)[number], number> = {
    "": notas.filter((n) => n.situacao === "ABERTA" || n.situacao === "VENCIDA").length,
    vencidas: notas.filter((n) => n.situacao === "VENCIDA").length,
    pagas: notas.filter((n) => n.situacao === "PAGA").length,
    canceladas: notas.filter((n) => n.situacao === "CANCELADA").length,
    todas: notas.length,
  };
  const visiveis = notas.filter((n) =>
    filtro === "" ? n.situacao === "ABERTA" || n.situacao === "VENCIDA" : filtro === "vencidas" ? n.situacao === "VENCIDA" : filtro === "pagas" ? n.situacao === "PAGA" : filtro === "canceladas" ? n.situacao === "CANCELADA" : true,
  );

  const link = (v: string) => comEmpresa("/contas-a-pagar", selecionada, { situacao: v || undefined, busca: busca || undefined });
  const empresasLancamento = equipe ? escopo.empresas.map((e) => ({ id: e.id, nome: e.nomeFantasia })) : [];

  return (
    <>
      <CabecalhoPagina
        titulo="Contas a pagar"
        descricao={equipe ? `${nomeDoEscopo(escopo)} · notas de fornecedores visíveis ao cliente` : nomeDoEscopo(escopo)}
        acoes={
          equipe &&
          empresasLancamento.length > 0 && (
            <>
              <ImportarNotas key={`imp-${selecionada ?? "-"}`} empresas={empresasLancamento} empresaPadrao={escopo.empresaId} />
              <NovaNotaFornecedor key={selecionada ?? "-"} empresas={empresasLancamento} empresaPadrao={escopo.empresaId} hojeIso={paraIso(dataHoje)} />
            </>
          )
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Em aberto" icone={Wallet} valor={formatarMoeda(soma(abertas))} detalhe={`${abertas.length} ${abertas.length === 1 ? "parcela" : "parcelas"}`} />
        <Indicador
          titulo="Vencidas"
          icone={AlertTriangle}
          valor={formatarMoeda(soma(vencidas))}
          tom={vencidas.length ? "critico" : undefined}
          detalhe={vencidas.length ? `${vencidas.length} ${vencidas.length === 1 ? "parcela vencida" : "parcelas vencidas"}` : "Nada vencido"}
        />
        <Indicador titulo="Vencem em 7 dias" icone={CalendarClock} valor={formatarMoeda(soma(proximas))} tom={proximas.length ? "atencao" : undefined} detalhe={`${proximas.length} ${proximas.length === 1 ? "parcela" : "parcelas"}`} />
        <Indicador titulo="Pagas no mês" icone={CheckCheck} valor={formatarMoeda(soma(pagasMes))} tom="ok" detalhe={`${pagasMes.length} ${pagasMes.length === 1 ? "parcela" : "parcelas"}`} />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <BuscaUrl placeholder="Fornecedor ou número da nota" rotulo="Buscar nota" />
          <Segmentos
            rotulo="Situação"
            ativo={filtro}
            link={link}
            opcoes={[
              { valor: "", rotulo: "Em aberto", contagem: conta[""] },
              { valor: "vencidas", rotulo: "Com parcela vencida", contagem: conta.vencidas },
              { valor: "pagas", rotulo: "Pagas", contagem: conta.pagas },
              { valor: "canceladas", rotulo: "Canceladas", contagem: conta.canceladas },
              { valor: "todas", rotulo: "Todas", contagem: conta.todas },
            ]}
          />
        </CardHeader>

        {visiveis.length === 0 ? (
          <EstadoVazio
            icone={Receipt}
            titulo={notas.length === 0 ? "Nenhuma nota lançada" : "Nenhuma nota com esses filtros"}
            descricao={notas.length === 0 ? (equipe ? "Lance as notas dos fornecedores pelo botão Nova nota." : "As notas lançadas pela AL Assessorias aparecem aqui.") : "Ajuste os filtros acima."}
          />
        ) : (
          <ul className="divide-y">
            {visiveis.map((n) => (
              <li key={n.id} className={cn("px-4 py-4", n.situacao === "CANCELADA" && "opacity-60")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{n.fornecedor}</p>
                    <p className="text-xs text-muted-foreground">
                      NF {n.numero} · {ROTULO_CONDICAO[n.condicao]}
                      {n.parcelas.length > 1 ? ` em ${n.parcelas.length}x` : ""} · {ROTULO_FORMA[n.formaPagamento]} · lançada em {formatarData(n.criadoEm)}
                      {escopo.todas && (
                        <>
                          {" · "}
                          <span aria-hidden className="inline-block size-2 rounded-full align-middle" style={{ backgroundColor: n.empresa.corAba }} /> {n.empresa.nomeFantasia}
                        </>
                      )}
                    </p>
                    {n.observacao && <p className="mt-1 text-xs text-muted-foreground">{n.observacao}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">{formatarMoeda(n.valorTotal)}</span>
                    {n.situacao === "CANCELADA" ? (
                      <StatusBadge tom="neutro">Cancelada</StatusBadge>
                    ) : n.situacao === "PAGA" ? (
                      <StatusBadge tom="ok">Paga</StatusBadge>
                    ) : n.situacao === "VENCIDA" ? (
                      <StatusBadge tom="critico">Parcela vencida</StatusBadge>
                    ) : (
                      <StatusBadge tom="info">Em aberto</StatusBadge>
                    )}
                    {equipe && n.situacao !== "CANCELADA" && n.situacao !== "PAGA" && !n.parcelas.some((p) => p.status === "PAGO") && <CancelarNota id={n.id} rotulo={`NF ${n.numero} · ${n.fornecedor}`} />}
                  </div>
                </div>

                <ul className="mt-3 grid gap-1.5">
                  {n.parcelas.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-muted/40 px-3 py-1.5 text-sm">
                      <span className="w-12 text-xs text-muted-foreground">{n.parcelas.length > 1 ? `${p.numero}/${n.parcelas.length}` : "Única"}</span>
                      <span className="w-28">Venc. {formatarData(p.vencimento)}</span>
                      <span className="w-28 tabular-nums">{formatarMoeda(p.valor)}</span>
                      <StatusBadge tom={TOM_SITUACAO_PARCELA[p.situacao as SituacaoParcela]}>
                        {p.situacao === "PAGA" && p.pagamento ? `Paga em ${formatarData(p.pagamento)}` : ROTULO_SITUACAO_PARCELA[p.situacao]}
                      </StatusBadge>
                      {equipe && p.status === "PENDENTE" && n.situacao !== "CANCELADA" && (
                        <span className="ml-auto">
                          <PagarParcela lancamentoId={p.lancamentoId} rotulo={`${n.parcelas.length > 1 ? `Parcela ${p.numero}/${n.parcelas.length}` : "Parcela única"} · ${formatarMoeda(p.valor)}`} hojeIso={paraIso(dataHoje)} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
