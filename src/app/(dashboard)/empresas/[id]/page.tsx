import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { competenciaAtualDb, diasEntre, formatarCompetenciaDb, formatarData, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { feriadosDaUf } from "@/lib/dal/feriados";
import { descreverRegra, proximoVencimento, ROTULO_AJUSTE } from "@/lib/obrigacoes";
import { ROTULO_FOLHA, ROTULO_REGIME, ROTULO_SITUACAO, SITUACOES, TOM_FOLHA, TOM_SITUACAO } from "@/lib/rotulos";
import { formatarCnpj } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge, type Tom } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormEmpresa } from "../form-empresa";
import { FormObrigacao } from "./form-obrigacao";
import { SeletorFolha } from "./seletor-folha";

export const metadata: Metadata = { title: "Empresa" };

function tomPrazo(dias: number): Tom {
  if (dias <= 3) return "critico";
  if (dias <= 7) return "atencao";
  return "neutro";
}

export default async function Pagina({ params }: PageProps<"/empresas/[id]">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { id } = await params;
  if (!(await podeAcessarEmpresa(usuario, id))) notFound();

  const empresa = await db.empresa.findUnique({
    where: { id },
    include: {
      analistaResponsavel: { select: { nome: true } },
      obrigacoes: { orderBy: [{ ativa: "desc" }, { regra: "asc" }, { dia: "asc" }] },
      folhas: { orderBy: { competencia: "desc" }, take: 6 },
    },
  });
  if (!empresa) notFound();

  const admin = usuario.perfil === "ADMIN";
  const dataHoje = hoje();
  const competencia = competenciaAtualDb();
  const competenciaIso = paraIso(competencia);

  const [porSituacao, analistas, feriados] = await Promise.all([
    db.colaborador.groupBy({ by: ["situacao"], where: { empresaId: id }, _count: { _all: true } }),
    admin
      ? db.usuario.findMany({ where: { perfil: "ANALISTA", ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } })
      : Promise.resolve([]),
    feriadosDaUf(empresa.uf, somarDias(dataHoje, -40), somarDias(dataHoje, 430)),
  ]);

  const qtd = (s: string) => porSituacao.find((g) => g.situacao === s)?._count._all ?? 0;
  const statusAtual = empresa.folhas.find((f) => paraIso(f.competencia) === competenciaIso)?.status ?? "ABERTA";

  const obrigacoes = empresa.obrigacoes
    .map((o) => {
      const prox = proximoVencimento(o, dataHoje, feriados);
      return { ...o, ...prox, dias: diasEntre(dataHoje, prox.vencimento) };
    })
    .sort((a, b) => Number(b.ativa) - Number(a.ativa) || a.vencimento.getTime() - b.vencimento.getTime());

  const dadosForm = {
    id: empresa.id,
    razaoSocial: empresa.razaoSocial,
    nomeFantasia: empresa.nomeFantasia,
    cnpj: empresa.cnpj,
    regime: empresa.regime,
    cidade: empresa.cidade,
    uf: empresa.uf as "SP",
    jornadaPadrao: empresa.jornadaPadrao,
    jornadaSemanalHoras: String(empresa.jornadaSemanalMin / 60).replace(".", ","),
    sindicato: empresa.sindicato ?? "",
    corAba: empresa.corAba,
    analistaResponsavelId: empresa.analistaResponsavelId ?? "",
    ativa: empresa.ativa,
  };

  return (
    <>
      <Link
        href={comEmpresa("/empresas", empresa.ativa ? empresa.id : null)}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Empresas
      </Link>
      <CabecalhoPagina
        titulo={
          <span className="flex items-center gap-2.5">
            <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: empresa.corAba }} />
            {empresa.nomeFantasia}
            {!empresa.ativa && <StatusBadge tom="neutro">Inativa</StatusBadge>}
          </span>
        }
        descricao={`${empresa.razaoSocial} · CNPJ ${formatarCnpj(empresa.cnpj)}`}
        acoes={
          <>
            <Button variant="outline" asChild>
              <Link href={comEmpresa("/colaboradores", empresa.id)}>
                <Users /> Colaboradores
              </Link>
            </Button>
            <FormEmpresa empresa={dadosForm} analistas={analistas} admin={admin} variante="botao" />
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cadastro</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Regime</dt>
              <dd>{ROTULO_REGIME[empresa.regime]}</dd>
              <dt className="text-muted-foreground">Local</dt>
              <dd>
                {empresa.cidade}/{empresa.uf}
              </dd>
              <dt className="text-muted-foreground">Jornada</dt>
              <dd>
                {empresa.jornadaPadrao}
                <span className="block text-xs text-muted-foreground">{empresa.jornadaSemanalMin / 60}h por semana</span>
              </dd>
              <dt className="text-muted-foreground">Sindicato</dt>
              <dd>{empresa.sindicato ?? "—"}</dd>
              <dt className="text-muted-foreground">Analista</dt>
              <dd>{empresa.analistaResponsavel?.nome ?? "—"}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quadro de pessoal</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {SITUACOES.map((s) => (
                <li key={s}>
                  <Link
                    href={comEmpresa("/colaboradores", empresa.id, { situacao: s })}
                    className="flex items-center justify-between rounded-md px-2 py-1 -mx-2 hover:bg-muted"
                  >
                    <StatusBadge tom={TOM_SITUACAO[s]}>{ROTULO_SITUACAO[s]}</StatusBadge>
                    <span className="tabular font-medium">{qtd(s)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Folha</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-sm text-muted-foreground">{formatarCompetenciaDb(competencia)}</p>
              <SeletorFolha empresaId={empresa.id} competencia={competenciaIso} status={statusAtual} />
            </div>
            {empresa.folhas.some((f) => paraIso(f.competencia) !== competenciaIso) && (
              <ul className="divide-y border-t text-sm">
                {empresa.folhas
                  .filter((f) => paraIso(f.competencia) !== competenciaIso)
                  .map((f) => (
                    <li key={f.id} className="flex items-center justify-between py-2">
                      <span className="text-muted-foreground">{formatarCompetenciaDb(f.competencia)}</span>
                      <StatusBadge tom={TOM_FOLHA[f.status]}>{ROTULO_FOLHA[f.status]}</StatusBadge>
                    </li>
                  ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6 gap-0 py-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-4">
          <div>
            <CardTitle className="text-base">Obrigações e prazos</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Vencimentos calculados com fins de semana e feriados nacionais e de {empresa.uf}.
            </p>
          </div>
          <FormObrigacao empresaId={empresa.id} />
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Obrigação</TableHead>
              <TableHead className="hidden md:table-cell">Regra</TableHead>
              <TableHead>Próximo vencimento</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {obrigacoes.map((o) => (
              <TableRow key={o.id} className={o.ativa ? undefined : "opacity-60"}>
                <TableCell className="pl-4">
                  <div className="font-medium">{o.descricao}</div>
                  <div className="text-xs text-muted-foreground">
                    Competência {formatarCompetenciaDb(o.competencia)}
                  </div>
                </TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                  {descreverRegra(o)}
                  {o.regra !== "DIA_UTIL" && o.ajuste !== "NENHUM" && (
                    <span className="block text-xs">{ROTULO_AJUSTE[o.ajuste]}</span>
                  )}
                </TableCell>
                <TableCell>
                  {o.ativa ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular text-sm">{formatarData(o.vencimento)}</span>
                      <StatusBadge tom={tomPrazo(o.dias)}>
                        {o.dias === 0 ? "Hoje" : o.dias === 1 ? "Amanhã" : `em ${o.dias} dias`}
                      </StatusBadge>
                    </div>
                  ) : (
                    <StatusBadge tom="neutro">Desativada</StatusBadge>
                  )}
                </TableCell>
                <TableCell>
                  <FormObrigacao
                    empresaId={empresa.id}
                    padrao={o.tipo !== "PERSONALIZADA"}
                    obrigacao={{
                      id: o.id,
                      empresaId: empresa.id,
                      descricao: o.descricao,
                      regra: o.regra,
                      dia: o.dia,
                      mes: o.mes,
                      ajuste: o.ajuste,
                      sabadoDiaUtil: o.sabadoDiaUtil,
                      ativa: o.ativa,
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
