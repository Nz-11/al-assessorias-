import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ChevronRight } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { competenciaAtualDb, formatarCompetenciaDb } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { ROTULO_FOLHA, ROTULO_REGIME, TOM_FOLHA } from "@/lib/rotulos";
import { formatarCnpj } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { StatusBadge } from "@/components/status-badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormEmpresa } from "./form-empresa";

export const metadata: Metadata = { title: "Empresas" };

export default async function Pagina({ searchParams }: PageProps<"/empresas">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { empresa, inativas } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  const admin = usuario.perfil === "ADMIN";
  const verInativas = admin && inativas === "1";
  const competencia = competenciaAtualDb();

  // Inativas não aparecem nas abas; o administrador as vê aqui sob demanda.
  const where = verInativas ? { ativa: false } : { id: { in: escopo.empresaIds } };

  const [empresas, porSituacao, analistas, totalInativas] = await Promise.all([
    db.empresa.findMany({
      where,
      orderBy: { nomeFantasia: "asc" },
      include: {
        analistaResponsavel: { select: { nome: true } },
        folhas: { where: { competencia }, select: { status: true } },
      },
    }),
    db.colaborador.groupBy({
      by: ["empresaId", "situacao"],
      where: verInativas ? { empresa: { ativa: false } } : { empresaId: { in: escopo.empresaIds } },
      _count: { _all: true },
    }),
    admin
      ? db.usuario.findMany({ where: { perfil: "ANALISTA", ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } })
      : Promise.resolve([]),
    admin ? db.empresa.count({ where: { ativa: false } }) : Promise.resolve(0),
  ]);

  const contagem = (empresaId: string) => {
    const linhas = porSituacao.filter((g) => g.empresaId === empresaId);
    const ativos = linhas.filter((g) => g.situacao !== "DESLIGADO").reduce((s, g) => s + g._count._all, 0);
    const exp = linhas.find((g) => g.situacao === "EXPERIENCIA")?._count._all ?? 0;
    const afast = linhas.find((g) => g.situacao === "AFASTADO")?._count._all ?? 0;
    return { ativos, exp, afast };
  };

  const selecionada = escopo.todas ? TODAS : escopo.empresaId;

  return (
    <>
      <CabecalhoPagina
        titulo={verInativas ? "Empresas inativas" : "Empresas"}
        descricao={
          verInativas
            ? "Fora das abas e das listas. Reative pelo cadastro."
            : `${nomeDoEscopo(escopo)} · folha de ${formatarCompetenciaDb(competencia)}`
        }
        acoes={
          admin && (
            <>
              {(totalInativas > 0 || verInativas) && (
                <Link
                  href={comEmpresa("/empresas", selecionada, { inativas: verInativas ? undefined : "1" })}
                  className="inline-flex h-9 items-center rounded-md px-3 text-sm text-muted-foreground hover:text-foreground"
                >
                  {verInativas ? "Ver empresas ativas" : `Ver inativas (${totalInativas})`}
                </Link>
              )}
              <FormEmpresa analistas={analistas} admin />
            </>
          )
        }
      />

      {empresas.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card">
          {verInativas ? (
            <EstadoVazio icone={Building2} titulo="Nenhuma empresa inativa" />
          ) : admin && totalInativas === 0 && escopo.empresas.length === 0 ? (
            <EstadoVazio
              icone={Building2}
              titulo="Nenhuma empresa cadastrada ainda"
              descricao="Cadastre a primeira empresa cliente para começar a lançar colaboradores, férias, ponto e documentos."
            >
              <div className="mt-2">
                <FormEmpresa analistas={analistas} admin />
              </div>
            </EstadoVazio>
          ) : (
            <EstadoVazio
              icone={Building2}
              titulo="Nenhuma empresa no seu acesso"
              descricao={admin ? undefined : "Peça a um administrador para vincular empresas ao seu usuário."}
            />
          )}
        </div>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Empresa</TableHead>
                <TableHead className="hidden lg:table-cell">Regime</TableHead>
                <TableHead className="hidden md:table-cell">Analista</TableHead>
                <TableHead className="text-right">Colaboradores</TableHead>
                <TableHead>Folha</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {empresas.map((e) => {
                const c = contagem(e.id);
                const status = e.folhas[0]?.status ?? "ABERTA";
                const href = comEmpresa(`/empresas/${e.id}`, e.ativa ? e.id : selecionada);
                return (
                  <TableRow key={e.id} className="group relative">
                    <TableCell className="pl-4">
                      <Link href={href} className="flex items-center gap-2.5 font-medium after:absolute after:inset-0">
                        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: e.corAba }} />
                        <span>
                          {e.nomeFantasia}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {formatarCnpj(e.cnpj)} · {e.cidade}/{e.uf}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{ROTULO_REGIME[e.regime]}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{e.analistaResponsavel?.nome ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <span className="tabular font-medium">{c.ativos}</span>
                      {(c.exp > 0 || c.afast > 0) && (
                        <span className="block text-xs text-muted-foreground">
                          {[c.exp && `${c.exp} em exp.`, c.afast && `${c.afast} afast.`].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tom={TOM_FOLHA[status]}>{ROTULO_FOLHA[status]}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
