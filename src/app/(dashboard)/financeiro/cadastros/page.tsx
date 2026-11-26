import type { Metadata } from "next";
import { FolderTree, Landmark, Tags } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { formatarData, formatarMoeda, paraIso } from "@/lib/datas";
import { TODAS } from "@/lib/empresa-param";
import { CATEGORIAS, ROTULO_TIPO_LANCAMENTO } from "@/lib/financeiro";
import { cadastrosFinanceiros, estruturaFinanceira, MSG_ESTRUTURA_COMPLETA } from "@/lib/dal/financeiro";
import { cn } from "@/lib/utils";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AvisoEstruturaCompleta, NavegacaoFinanceiro } from "../navegacao";
import { Alternar, FormConta, NovoItem } from "./componentes";

export const metadata: Metadata = { title: "Financeiro · Cadastros" };

export default async function Pagina({ searchParams }: PageProps<"/financeiro/cadastros">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const { completa } = await estruturaFinanceira();
  const cad = await cadastrosFinanceiros(escopo.empresaIds);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const empresas = escopo.empresas.map((e) => ({ id: e.id, nome: e.nomeFantasia }));
  const nomeEmpresa = (id: string) => escopo.empresas.find((e) => e.id === id)?.nomeFantasia ?? "";
  const bloqueio = completa ? undefined : MSG_ESTRUTURA_COMPLETA;

  return (
    <>
      <CabecalhoPagina titulo="Financeiro" descricao={nomeDoEscopo(escopo)} acoes={empresas.length > 0 && <FormConta empresas={empresas} empresaPadrao={escopo.empresaId} desativado={bloqueio} />} />
      <NavegacaoFinanceiro ativa="cadastros" empresa={selecionada} />
      {!completa && <AvisoEstruturaCompleta area="A área de contas bancárias, centros de custo e categorias" />}

      <Card className="mb-6 gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">Contas bancárias</CardTitle>
        </CardHeader>
        {cad.contas.length === 0 ? (
          <EstadoVazio icone={Landmark} titulo="Nenhuma conta bancária cadastrada" descricao="Cadastre as contas para vincular lançamentos e importar extratos." />
        ) : (
          <ul className="divide-y">
            {cad.contas.map((c) => (
              <li key={c.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", !c.ativa && "opacity-60")}>
                <div className="min-w-48 flex-1">
                  <p className="font-medium">
                    {c.nome} {!c.ativa && <StatusBadge tom="neutro">Desativada</StatusBadge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {c.banco}
                    {c.agencia && ` · ag. ${c.agencia}`}
                    {c.numero && ` · cc ${c.numero}`}
                    {escopo.todas && ` · ${nomeEmpresa(c.empresaId)}`}
                  </p>
                </div>
                <div className="tabular text-right text-sm">
                  {formatarMoeda(c.saldoInicial)}
                  <span className="block text-xs text-muted-foreground">saldo inicial{c.dataSaldoInicial && ` em ${formatarData(c.dataSaldoInicial)}`}</span>
                </div>
                <div className="flex">
                  <FormConta
                    empresas={empresas}
                    empresaPadrao={c.empresaId}
                    conta={{
                      id: c.id,
                      empresaId: c.empresaId,
                      nome: c.nome,
                      banco: c.banco,
                      agencia: c.agencia ?? "",
                      numero: c.numero ?? "",
                      saldoInicial: Number(c.saldoInicial).toFixed(2).replace(".", ","),
                      dataSaldoInicial: paraIso(c.dataSaldoInicial),
                    }}
                  />
                  <Alternar id={c.id} ativo={c.ativa} rotulo={c.nome} alvo="conta" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Centros de custo</CardTitle>
          </CardHeader>
          {empresas.length > 0 && <NovoItem empresas={empresas} empresaPadrao={escopo.empresaId} alvo="centro" desativado={bloqueio} />}
          {cad.centros.length === 0 ? (
            <EstadoVazio icone={FolderTree} titulo="Nenhum centro de custo" descricao="Opcional: use para separar despesas por área ou unidade." />
          ) : (
            <ul className="divide-y">
              {cad.centros.map((c) => (
                <li key={c.id} className={cn("flex items-center justify-between gap-2 px-4 py-2.5 text-sm", !c.ativo && "opacity-60")}>
                  <span>
                    {c.nome}
                    {escopo.todas && <span className="text-xs text-muted-foreground"> · {nomeEmpresa(c.empresaId)}</span>}
                  </span>
                  <Alternar id={c.id} ativo={c.ativo} rotulo={c.nome} alvo="centro" />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Categorias financeiras</CardTitle>
          </CardHeader>
          {empresas.length > 0 && <NovoItem empresas={empresas} empresaPadrao={escopo.empresaId} alvo="categoria" desativado={bloqueio} />}
          <CardContent className="space-y-4 py-4 text-sm">
            {(["RECEITA", "DESPESA"] as const).map((t) => (
              <section key={t}>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{ROTULO_TIPO_LANCAMENTO[t]}s</h3>
                <ul className="flex flex-wrap gap-1.5">
                  {CATEGORIAS[t].map((c) => (
                    <li key={c}>
                      <StatusBadge tom="neutro">{c} · padrão</StatusBadge>
                    </li>
                  ))}
                </ul>
                {cad.categorias.filter((c) => c.tipo === t).length > 0 && (
                  <ul className="mt-2 divide-y rounded-md border">
                    {cad.categorias
                      .filter((c) => c.tipo === t)
                      .map((c) => (
                        <li key={c.id} className={cn("flex items-center justify-between gap-2 px-3 py-1.5", !c.ativa && "opacity-60")}>
                          <span>
                            {c.nome}
                            {escopo.todas && <span className="text-xs text-muted-foreground"> · {nomeEmpresa(c.empresaId)}</span>}
                          </span>
                          <Alternar id={c.id} ativo={c.ativa} rotulo={c.nome} alvo="categoria" />
                        </li>
                      ))}
                  </ul>
                )}
              </section>
            ))}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Tags className="size-3.5" /> As categorias padrão valem para todas as empresas; as próprias, só para a empresa em que foram criadas.
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
