import type { Metadata } from "next";
import { Ban, CopyCheck, Download, FileQuestion, FileText, HandCoins, Receipt } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarMoeda, hoje, paraIso } from "@/lib/datas";
import { comEmpresa, PARAM_EMPRESA, TODAS } from "@/lib/empresa-param";
import { fimDoMes, inicioDoMes, lerPeriodo, mesDeData, mesIso, somarMeses } from "@/lib/periodo";
import { um, umDe } from "@/lib/params";
import { categoriasDisponiveis } from "@/lib/financeiro";
import { formatarDocumento, ROTULO_FIN_NOTA, ROTULO_TIPO_NOTA, TOM_FIN_NOTA, type SituacaoFinanceiraNota } from "@/lib/notas";
import { formatarTamanho } from "@/lib/documentos";
import { cadastrosFinanceiros, estruturaFinanceira, MSG_ESTRUTURA_COMPLETA } from "@/lib/dal/financeiro";
import { listarNotas } from "@/lib/dal/notas";
import { statusStorage } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { BuscaUrl } from "@/components/busca-url";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AvisoEstruturaCompleta, NavegacaoFinanceiro } from "../navegacao";
import { cancelarNotaFiscal } from "./actions";
import { AnexarArquivo, Desvincular, FormNota, GerarLancamento, VincularLancamento } from "./componentes";

export const metadata: Metadata = { title: "Financeiro · Notas fiscais" };

const FIN: SituacaoFinanceiraNota[] = ["SEM_LANCAMENTO", "PENDENTE", "VENCIDA", "PARCIAL", "QUITADA", "CANCELADA"];

export default async function Pagina({ searchParams }: PageProps<"/financeiro/notas">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const { completa } = await estruturaFinanceira();
  const dataHoje = hoje();
  const atual = mesDeData(dataHoje);
  const periodo = sp.de || sp.ate ? lerPeriodo(sp.de, sp.ate, atual) : { de: somarMeses(atual, -2), ate: atual };
  const de = inicioDoMes(periodo.de);
  const ate = fimDoMes(periodo.ate);
  const tipo = umDe(sp.tipo, ["ENTRADA", "SAIDA"] as const);
  const financeiro = umDe(sp.financeiro, FIN);
  const busca = um(sp.busca).trim().slice(0, 80);
  const empresasDados = await db.empresa.findMany({ where: { id: { in: escopo.empresaIds }, ativa: true }, select: { id: true, nomeFantasia: true, cnpj: true }, orderBy: { nomeFantasia: "asc" } });
  const empresasForm = empresasDados.map((e) => ({ id: e.id, nome: e.nomeFantasia, cnpj: e.cnpj }));

  const cabecalho = (
    <>
      <CabecalhoPagina
        titulo="Financeiro"
        descricao={nomeDoEscopo(escopo)}
        acoes={empresasForm.length > 0 && <FormNota key={selecionada ?? "-"} empresas={empresasForm} empresaPadrao={escopo.empresaId} desativado={completa ? undefined : MSG_ESTRUTURA_COMPLETA} />}
      />
      <NavegacaoFinanceiro ativa="notas" empresa={selecionada} />
    </>
  );
  if (!completa) {
    return (
      <>
        {cabecalho}
        <AvisoEstruturaCompleta area="O controle de notas fiscais" />
        <p className="text-sm text-muted-foreground">Registro e acompanhamento de notas emitidas e recebidas. Não há emissão nem transmissão à SEFAZ.</p>
      </>
    );
  }

  const [notas, storage, cad, livres] = await Promise.all([
    listarNotas(escopo.empresaIds, { de, ate, tipo: tipo || undefined, financeiro: financeiro || undefined, busca: busca || undefined }, dataHoje),
    statusStorage(),
    cadastrosFinanceiros(escopo.empresaIds),
    db.lancamentoFinanceiro.findMany({
      where: { empresaId: { in: escopo.empresaIds }, notaFiscalId: null, status: { not: "CANCELADO" } },
      select: { id: true, empresaId: true, tipo: true, descricao: true, valor: true, vencimento: true },
      orderBy: { vencimento: "desc" },
      take: 300,
    }),
  ]);
  const ativas = notas.filter((n) => n.situacao === "ATIVA");
  const pendentePagar = ativas.filter((n) => n.tipo === "ENTRADA").reduce((s, n) => s + n.lancamentos.filter((l) => l.status === "PENDENTE").reduce((a, l) => a + l.valor, 0), 0);
  const pendenteReceber = ativas.filter((n) => n.tipo === "SAIDA").reduce((s, n) => s + n.lancamentos.filter((l) => l.status === "PENDENTE").reduce((a, l) => a + l.valor, 0), 0);
  const semLanc = ativas.filter((n) => n.financeiro === "SEM_LANCAMENTO" || n.financeiro === "PARCIAL").length;
  const duplicadas = notas.filter((n) => n.possivelDuplicada).length;
  const link = (extras: Record<string, string | undefined>) =>
    comEmpresa("/financeiro/notas", selecionada, { de: mesIso(periodo.de), ate: mesIso(periodo.ate), tipo: tipo || undefined, financeiro: financeiro || undefined, busca: busca || undefined, ...extras });
  const exportar = `/api/financeiro/exportar?${new URLSearchParams({
    tipo: "notas",
    ...(selecionada ? { [PARAM_EMPRESA]: selecionada } : {}),
    de: paraIso(de),
    ate: paraIso(ate),
    ...(tipo ? { tipoNota: tipo } : {}),
    ...(financeiro ? { financeiro } : {}),
    ...(busca ? { busca } : {}),
  })}`;
  const indisponivel = storage.ativo ? undefined : storage.motivo;

  return (
    <>
      {cabecalho}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <form method="get" action="/financeiro/notas" className="flex flex-wrap items-end gap-2">
          {selecionada && <input type="hidden" name={PARAM_EMPRESA} value={selecionada} />}
          <div className="grid gap-1">
            <Label htmlFor="nf-de" className="text-xs">
              Emissão de
            </Label>
            <Input id="nf-de" type="month" name="de" defaultValue={mesIso(periodo.de)} className="w-40" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="nf-ate" className="text-xs">
              até
            </Label>
            <Input id="nf-ate" type="month" name="ate" defaultValue={mesIso(periodo.ate)} className="w-40" />
          </div>
          <Button type="submit" variant="secondary">
            Aplicar
          </Button>
        </form>
        <Button variant="outline" asChild>
          <a href={exportar} download>
            <Download /> Exportar Excel
          </a>
        </Button>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Notas no período" icone={FileText} valor={notas.length} detalhe={`${notas.length - ativas.length} canceladas`} />
        <Indicador titulo="A pagar (notas recebidas)" icone={HandCoins} tom={pendentePagar ? "atencao" : undefined} valor={formatarMoeda(pendentePagar)} detalhe={`A receber (emitidas): ${formatarMoeda(pendenteReceber)}`} />
        <Indicador titulo="Sem lançamento completo" icone={FileQuestion} tom={semLanc ? "atencao" : undefined} valor={semLanc} detalhe="Notas ativas não lançadas ou lançadas em parte" />
        <Indicador titulo="Possíveis duplicidades" icone={CopyCheck} tom={duplicadas ? "critico" : undefined} valor={duplicadas} detalhe="Mesmo emitente e número, ou mesmo valor e data" />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4">
          <div className="flex flex-wrap items-center gap-2">
            <BuscaUrl placeholder="Fornecedor/cliente, número, CNPJ ou chave" rotulo="Buscar nota" />
            <FiltroSelect parametro="financeiro" rotulo="Situação" rotuloTodos="Todas as situações" className="w-52" opcoes={FIN.map((f) => ({ valor: f, rotulo: ROTULO_FIN_NOTA[f] }))} />
          </div>
          <Segmentos
            rotulo="Tipo"
            ativo={tipo}
            link={(v) => link({ tipo: v || undefined })}
            opcoes={[
              { valor: "", rotulo: "Todas" },
              { valor: "ENTRADA", rotulo: "Recebidas (fornecedores)" },
              { valor: "SAIDA", rotulo: "Emitidas (clientes)" },
            ]}
          />
        </CardHeader>
        {notas.length === 0 ? (
          <EstadoVazio icone={Receipt} titulo="Nenhuma nota no período" descricao="Registre as notas emitidas e recebidas pelo botão Nova nota." />
        ) : (
          <ul className="divide-y">
            {notas.map((n) => {
              const saldo = Math.round((n.valorTotal - n.lancado) * 100) / 100;
              const tipoLanc = n.tipo === "ENTRADA" ? "DESPESA" : "RECEITA";
              const proprias = cad.categorias.filter((c) => c.empresaId === n.empresaId);
              const opcoesVinculo = livres
                .filter((l) => l.empresaId === n.empresaId && l.tipo === tipoLanc && Number(l.valor) <= saldo + 0.001)
                .map((l) => ({ id: l.id, rotulo: `${formatarData(l.vencimento)} · ${l.descricao.slice(0, 50)} · ${formatarMoeda(l.valor)}` }));
              return (
                <li key={n.id} className={cn("px-4 py-3", n.situacao === "CANCELADA" && "opacity-70")}>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1 basis-72">
                      <p className="text-sm font-medium">
                        {n.modelo} nº {n.numero}
                        {n.serie && `/${n.serie}`} · {n.nomeParte}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {ROTULO_TIPO_NOTA[n.tipo]} · emissão {formatarData(n.emissao)}
                        {n.vencimento && ` · vence ${formatarData(n.vencimento)}`} · emitente {formatarDocumento(n.cnpjEmitente)} · destinatário {formatarDocumento(n.cnpjDestinatario)}
                        {escopo.todas && ` · ${n.empresa.nomeFantasia}`}
                      </p>
                      {n.chaveAcesso && <p className="font-mono text-[11px] break-all text-muted-foreground">{n.chaveAcesso}</p>}
                      {n.observacao && <p className="text-xs text-muted-foreground">{n.observacao}</p>}
                      {n.lancamentos.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-xs">
                          {n.lancamentos.map((l) => (
                            <li key={l.id} className="flex items-center gap-1">
                              <span className={l.status === "CANCELADO" ? "line-through" : undefined}>
                                {l.descricao} · {formatarMoeda(l.valor)} · {l.status === "PAGO" ? `${l.tipo === "RECEITA" ? "recebido" : "pago"} ${formatarData(l.pagamento)}` : l.status === "CANCELADO" ? "cancelado" : `vence ${formatarData(l.vencimento)}`}
                              </span>
                              {n.situacao === "ATIVA" && l.status !== "PAGO" && <Desvincular lancamentoId={l.id} />}
                            </li>
                          ))}
                        </ul>
                      )}
                      {n.arquivos.length > 0 && (
                        <ul className="mt-1.5 flex flex-wrap gap-2 text-xs">
                          {n.arquivos.map((a) =>
                            storage.ativo ? (
                              <li key={a.id}>
                                <a href={`/api/financeiro/notas/arquivos/${a.id}`} target="_blank" rel="noopener" className="text-primary hover:underline">
                                  {a.tipo}: {a.nome} ({formatarTamanho(a.tamanhoBytes)})
                                </a>
                              </li>
                            ) : (
                              <li key={a.id} className="text-muted-foreground">
                                {a.tipo}: {a.nome}
                              </li>
                            ),
                          )}
                        </ul>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="tabular text-sm font-medium">{formatarMoeda(n.valorTotal)}</span>
                      <div className="flex flex-wrap justify-end gap-1">
                        <StatusBadge tom={TOM_FIN_NOTA[n.financeiro]}>{ROTULO_FIN_NOTA[n.financeiro]}</StatusBadge>
                        {n.possivelDuplicada && <StatusBadge tom="critico">Possível duplicidade</StatusBadge>}
                      </div>
                    </div>
                  </div>
                  {n.situacao === "ATIVA" && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {saldo > 0 && (
                        <GerarLancamento
                          notaId={n.id}
                          saldo={saldo}
                          tipo={n.tipo}
                          vencimentoPadrao={paraIso(n.vencimento ?? n.emissao)}
                          categorias={categoriasDisponiveis(tipoLanc, proprias)}
                          contas={cad.contas.filter((c) => c.empresaId === n.empresaId && c.ativa).map((c) => ({ id: c.id, nome: c.nome }))}
                          centros={cad.centros.filter((c) => c.empresaId === n.empresaId && c.ativo).map((c) => ({ id: c.id, nome: c.nome }))}
                        />
                      )}
                      {saldo > 0 && <VincularLancamento notaId={n.id} opcoes={opcoesVinculo} />}
                      <FormNota
                        empresas={empresasForm}
                        empresaPadrao={n.empresaId}
                        nota={{
                          id: n.id,
                          empresaId: n.empresaId,
                          tipo: n.tipo,
                          modelo: n.modelo as "NF-e",
                          numero: n.numero,
                          serie: n.serie,
                          chaveAcesso: n.chaveAcesso ?? "",
                          cnpjEmitente: formatarDocumento(n.cnpjEmitente),
                          cnpjDestinatario: formatarDocumento(n.cnpjDestinatario),
                          nomeParte: n.nomeParte,
                          emissao: paraIso(n.emissao),
                          vencimento: paraIso(n.vencimento),
                          valorTotal: n.valorTotal.toFixed(2).replace(".", ","),
                          observacao: n.observacao ?? "",
                        }}
                      />
                      <AnexarArquivo notaId={n.id} indisponivel={indisponivel} />
                      <DialogoConfirmacao
                        gatilho={
                          <Button size="sm" variant="ghost">
                            <Ban /> Cancelar
                          </Button>
                        }
                        titulo="Cancelar nota fiscal?"
                        descricao="A nota fica registrada como cancelada (não é excluída). Notas com lançamento pago vinculado não podem ser canceladas."
                        rotuloConfirmar="Cancelar nota"
                        destrutivo
                        motivo={{ rotulo: "Motivo" }}
                        executar={async (motivo) => {
                          "use server";
                          return cancelarNotaFiscal({ id: n.id, motivo });
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {!storage.ativo && <p className="mt-3 text-xs text-muted-foreground">Anexos XML/PDF desativados: {storage.motivo}</p>}
    </>
  );
}
