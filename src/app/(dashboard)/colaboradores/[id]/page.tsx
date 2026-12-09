import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Palmtree, Pencil, RotateCcw } from "lucide-react";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { obterColaborador, outrosVinculos } from "@/lib/dal/colaboradores";
import { salarioFamiliaDoAno } from "@/lib/dal/parametros";
import { diasEntre, fimExperiencia, formatarData, formatarMoeda, hoje, idade, paraIso } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { ROTULO_HISTORICO, ROTULO_PARENTESCO, ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/rotulos";
import { formatarCpf, mascararCpf } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ExcluirDependente, FormDependente } from "./form-dependente";
import { ExcluirColaborador, TrocarEmpresa } from "./acoes-admin";
import { empresasPermitidas } from "@/lib/escopo";

export const metadata: Metadata = { title: "Colaborador" };

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm">{children || "—"}</dd>
    </div>
  );
}

export default async function Pagina({ params, searchParams }: PageProps<"/colaboradores/[id]">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const { id } = await params;
  const { empresa } = await searchParams;
  const c = await obterColaborador(usuario, id);
  if (!c) notFound();

  const equipe = eEquipe(usuario);
  const empresaParam = (Array.isArray(empresa) ? empresa[0] : empresa) ?? c.empresaId;
  const dataHoje = hoje();
  const [vinculos, sf] = await Promise.all([outrosVinculos(usuario, c.cpf, c.id), salarioFamiliaDoAno(dataHoje.getUTCFullYear())]);
  const desligado = c.situacao === "DESLIGADO";
  const editavel = equipe && !desligado;
  const admin = usuario.perfil === "ADMIN";
  // Destinos da troca de empresa: empresas ativas do acesso, exceto a atual.
  const destinos = admin && !desligado ? (await empresasPermitidas(usuario)).filter((e) => e.id !== c.empresaId) : [];

  const exp = fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2);
  const afastamento = c.afastamentos[0];
  // Salário-família: cotas devidas pelos dependentes marcados (critério: salário base × limite do ano).
  const cotasSf = c.dependentes.filter((d) => d.salarioFamilia && idade(d.dataNascimento, dataHoje) < 14).length;
  const elegivelSf = sf ? Number(c.salario) <= sf.limiteRemuneracao : null;
  const temVinculoAtivo = vinculos.some((v) => v.empresaId === c.empresaId && v.situacao !== "DESLIGADO");

  return (
    <>
      <Link
        href={comEmpresa("/colaboradores", empresaParam)}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Colaboradores
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            {c.nome}
            <StatusBadge tom={TOM_SITUACAO[c.situacao]}>{ROTULO_SITUACAO[c.situacao]}</StatusBadge>
          </span>
        }
        descricao={
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: c.empresa.corAba }} />
              {c.empresa.nomeFantasia}
            </span>
            · {c.cargo}
            {c.matricula && <> · mat. {c.matricula}</>}
          </span>
        }
        acoes={
          <>
            <Button variant="outline" asChild>
              <Link href={comEmpresa("/ferias", empresaParam, { colaborador: c.id })}>
                <Palmtree /> Férias
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={comEmpresa("/documentos", empresaParam, { colaborador: c.id })}>
                <FileText /> Documentos
              </Link>
            </Button>
            {editavel && (
              <Button asChild>
                <Link href={comEmpresa(`/colaboradores/${c.id}/editar`, empresaParam)}>
                  <Pencil /> Editar
                </Link>
              </Button>
            )}
            {admin && !desligado && <TrocarEmpresa colaboradorId={c.id} nome={c.nome} empresas={destinos} />}
            {admin && <ExcluirColaborador colaboradorId={c.id} nome={c.nome} empresaId={c.empresaId} />}
            {equipe && desligado && !temVinculoAtivo && c.empresa.ativa && (
              <Button asChild>
                <Link href={comEmpresa("/colaboradores/novo", empresaParam, { readmitir: c.id })}>
                  <RotateCcw /> Readmitir
                </Link>
              </Button>
            )}
          </>
        }
      />

      {/* Avisos de contexto */}
      {c.situacao === "EXPERIENCIA" && (
        <div className="mb-4 rounded-lg border border-info/30 bg-info-bg px-4 py-3 text-sm text-info">
          Contrato de experiência: 1º período até <strong className="tabular">{formatarData(exp.fim1)}</strong>
          {exp.fim2 && (
            <>
              {" "}· prorrogação até <strong className="tabular">{formatarData(exp.fim2)}</strong>
            </>
          )}
          {(() => {
            const alvo = exp.fim1 >= dataHoje ? exp.fim1 : exp.fim2;
            if (!alvo) return null;
            const d = diasEntre(dataHoje, alvo);
            return d >= 0 ? ` (faltam ${d} dias)` : ` (venceu há ${-d} dias — atualize a situação)`;
          })()}
        </div>
      )}
      {afastamento && (
        <div className="mb-4 rounded-lg border border-atencao/30 bg-atencao-bg px-4 py-3 text-sm text-atencao">
          Afastado desde {formatarData(afastamento.inicio)}
          {afastamento.retornoPrevisto && <> · retorno previsto em {formatarData(afastamento.retornoPrevisto)}</>}
          {afastamento.exigeAsoRetorno && " · exige ASO de retorno"}
        </div>
      )}
      {desligado && (
        <div className="mb-4 rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">
          Vínculo encerrado em {formatarData(c.dataDesligamento)}. Os dados ficam somente para consulta.
          {temVinculoAtivo && " Há um vínculo ativo deste CPF nesta empresa (veja “Vínculos”)."}
        </div>
      )}

      <Tabs defaultValue="dados">
        <TabsList>
          <TabsTrigger value="dados">Dados</TabsTrigger>
          <TabsTrigger value="dependentes">Dependentes ({c.dependentes.length})</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
          {vinculos.length > 0 && <TabsTrigger value="vinculos">Vínculos ({vinculos.length + 1})</TabsTrigger>}
        </TabsList>

        <TabsContent value="dados" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contrato</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                <Item rotulo="Admissão">
                  <span className="tabular">{formatarData(c.dataAdmissao)}</span>
                </Item>
                <Item rotulo="Salário">
                  <span className="tabular">{formatarMoeda(c.salario)}</span>
                </Item>
                <Item rotulo="Cargo">
                  {c.cargo}
                  {c.cbo && <span className="block text-xs text-muted-foreground">CBO {c.cbo}</span>}
                </Item>
                <Item rotulo="Setor">{c.departamento}</Item>
                <Item rotulo="Jornada">
                  {c.jornada}
                  <span className="block text-xs text-muted-foreground">{c.jornadaSemanalMin / 60}h por semana</span>
                </Item>
                <Item rotulo="Experiência">
                  {c.diasExperiencia1} + {c.diasExperiencia2} dias
                </Item>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dados pessoais</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                <Item rotulo="CPF">
                  <span className="tabular">{equipe ? formatarCpf(c.cpf) : mascararCpf(c.cpf)}</span>
                </Item>
                <Item rotulo="RG">{equipe ? c.rg : c.rg && "•••••"}</Item>
                <Item rotulo="Nascimento">
                  {c.dataNascimento && (
                    <span className="tabular">
                      {formatarData(c.dataNascimento)} ({idade(c.dataNascimento)} anos)
                    </span>
                  )}
                </Item>
                <Item rotulo="PIS/NIS">{equipe ? c.pis : c.pis && "•••••"}</Item>
                <Item rotulo="Telefone">{c.telefone}</Item>
                <Item rotulo="E-mail">{c.email && <span className="break-all">{c.email}</span>}</Item>
                <div className="col-span-2">
                  <Item rotulo="Endereço">{c.endereco}</Item>
                </div>
              </dl>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="dependentes" className="mt-4">
          <Card className="gap-0 py-0">
            <CardHeader className="flex flex-row items-center justify-between border-b py-4">
              <CardTitle className="text-base">Dependentes</CardTitle>
              {editavel && <FormDependente colaboradorId={c.id} />}
            </CardHeader>
            {!desligado && (
              <div className="border-b px-6 py-3 text-sm">
                {!sf ? (
                  <span className="text-critico">
                    Parâmetros de salário-família de {dataHoje.getUTCFullYear()} não cadastrados.
                  </span>
                ) : elegivelSf ? (
                  <span className="text-muted-foreground">
                    Salário-família {sf.ano}: elegível (salário até {formatarMoeda(sf.limiteRemuneracao)}).{" "}
                    {cotasSf > 0 ? (
                      <strong className="font-medium text-foreground">
                        {cotasSf} {cotasSf === 1 ? "cota" : "cotas"} × {formatarMoeda(sf.cota)} = {formatarMoeda(cotasSf * sf.cota)}
                      </strong>
                    ) : (
                      "Nenhum dependente marcado."
                    )}
                  </span>
                ) : (
                  <span className={cotasSf > 0 ? "text-atencao" : "text-muted-foreground"}>
                    Salário-família {sf.ano}: sem direito (salário acima de {formatarMoeda(sf.limiteRemuneracao)}).
                    {cotasSf > 0 && " Há dependentes marcados — revise as marcações."}
                  </span>
                )}
              </div>
            )}
            {c.dependentes.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nenhum dependente cadastrado.</p>
            ) : (
              <ul className="divide-y">
                {c.dependentes.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 px-6 py-3">
                    <div className="min-w-48 flex-1">
                      <p className="font-medium">{d.nome}</p>
                      <p className="text-xs text-muted-foreground">
                        {ROTULO_PARENTESCO[d.parentesco]} · {formatarData(d.dataNascimento)} ({idade(d.dataNascimento)} anos)
                        {d.cpf && <> · CPF {mascararCpf(d.cpf)}</>}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {d.deduzIrrf && <StatusBadge tom="info">IRRF</StatusBadge>}
                      {d.salarioFamilia && <StatusBadge tom="ok">Salário-família</StatusBadge>}
                    </div>
                    {editavel && (
                      <div className="flex">
                        <FormDependente
                          colaboradorId={c.id}
                          dependente={{
                            id: d.id,
                            colaboradorId: c.id,
                            nome: d.nome,
                            cpf: d.cpf ? formatarCpf(d.cpf) : "",
                            dataNascimento: paraIso(d.dataNascimento),
                            parentesco: d.parentesco,
                            deduzIrrf: d.deduzIrrf,
                            salarioFamilia: d.salarioFamilia,
                          }}
                        />
                        <ExcluirDependente id={d.id} colaboradorId={c.id} nome={d.nome} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="historico" className="mt-4">
          <Card>
            <CardContent>
              {c.historico.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Sem eventos registrados.</p>
              ) : (
                <ol className="relative space-y-5 border-l pl-5">
                  {c.historico.map((h) => (
                    <li key={h.id} className="relative">
                      <span aria-hidden className="absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full border-2 border-background bg-primary" />
                      <p className="text-xs text-muted-foreground">
                        <span className="tabular">{formatarData(h.data)}</span> · {ROTULO_HISTORICO[h.tipo] ?? h.tipo}
                      </p>
                      <p className="text-sm">{h.descricao}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {vinculos.length > 0 && (
          <TabsContent value="vinculos" className="mt-4">
            <Card className="py-0">
              <ul className="divide-y">
                {[{ ...c, atual: true }, ...vinculos.map((v) => ({ ...v, atual: false }))].map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-sm">
                    <div>
                      {v.atual ? (
                        <span className="font-medium">Este vínculo</span>
                      ) : (
                        <Link href={comEmpresa(`/colaboradores/${v.id}`, empresaParam)} className="font-medium hover:underline">
                          {v.empresa.nomeFantasia}
                        </Link>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {v.cargo} · {formatarData(v.dataAdmissao)} – {v.dataDesligamento ? formatarData(v.dataDesligamento) : "atual"}
                      </p>
                    </div>
                    <StatusBadge tom={TOM_SITUACAO[v.situacao]}>{ROTULO_SITUACAO[v.situacao]}</StatusBadge>
                  </li>
                ))}
              </ul>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
