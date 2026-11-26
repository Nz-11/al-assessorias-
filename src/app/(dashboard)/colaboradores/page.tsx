import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { fimExperiencia, formatarData, hoje } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { ROTULO_SITUACAO, SITUACOES, TOM_SITUACAO } from "@/lib/rotulos";
import { mascararCpf, soDigitos } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { EstadoVazio } from "@/components/estado-vazio";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FiltrosColaboradores } from "./filtros";

export const metadata: Metadata = { title: "Colaboradores" };

const POR_PAGINA = 20;
const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Pagina({ searchParams }: PageProps<"/colaboradores">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const equipe = eEquipe(usuario);

  const busca = um(sp.busca).trim();
  const situacao = um(sp.situacao);
  const depto = um(sp.depto);
  const pagina = Math.max(1, Number.parseInt(um(sp.pagina), 10) || 1);

  const where: Prisma.ColaboradorWhereInput = { ...whereEmpresa(escopo) };
  if ((SITUACOES as readonly string[]).includes(situacao)) where.situacao = situacao as (typeof SITUACOES)[number];
  else if (situacao !== "todos") where.situacao = { not: "DESLIGADO" };
  if (depto) where.departamento = depto;
  if (busca) {
    const digitos = soDigitos(busca);
    where.OR = [
      { nome: { contains: busca, mode: "insensitive" } },
      { cargo: { contains: busca, mode: "insensitive" } },
      { matricula: busca },
      ...(digitos.length >= 3 && digitos.length === busca.replace(/[.\-\s]/g, "").length ? [{ cpf: { contains: digitos } }] : []),
    ];
  }

  const [total, colaboradores, departamentos] = await Promise.all([
    db.colaborador.count({ where }),
    db.colaborador.findMany({
      where,
      orderBy: [{ nome: "asc" }, { dataAdmissao: "desc" }],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: {
        id: true,
        nome: true,
        cpf: true,
        matricula: true,
        cargo: true,
        departamento: true,
        dataAdmissao: true,
        dataDesligamento: true,
        situacao: true,
        diasExperiencia1: true,
        diasExperiencia2: true,
        empresa: { select: { nomeFantasia: true, corAba: true } },
      },
    }),
    db.colaborador.findMany({
      where: { ...whereEmpresa(escopo), departamento: { not: null } },
      distinct: ["departamento"],
      select: { departamento: true },
      orderBy: { departamento: "asc" },
    }),
  ]);

  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const dataHoje = hoje();
  const podeAdmitir = equipe && escopo.empresas.length > 0;

  const linkPagina = (p: number) =>
    comEmpresa("/colaboradores", selecionada, { busca, situacao, depto, pagina: p > 1 ? String(p) : undefined });

  return (
    <>
      <CabecalhoPagina
        titulo="Colaboradores"
        descricao={`${nomeDoEscopo(escopo)} · ${total} ${total === 1 ? "registro" : "registros"}`}
        acoes={
          podeAdmitir && (
            <Button asChild>
              <Link href={comEmpresa("/colaboradores/novo", selecionada)}>
                <Plus /> Novo colaborador
              </Link>
            </Button>
          )
        }
      />

      {/* key: ao trocar de empresa os filtros começam do zero */}
      <FiltrosColaboradores key={selecionada ?? "nenhuma"} departamentos={departamentos.map((d) => d.departamento!).filter(Boolean)} />

      {colaboradores.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card">
          {busca || situacao || depto ? (
            <EstadoVazio icone={Users} titulo="Nenhum colaborador encontrado com esses filtros" />
          ) : escopo.empresas.length === 0 ? (
            <EstadoVazio
              icone={Users}
              titulo="Nenhuma empresa cadastrada ainda"
              descricao={equipe ? "Cadastre uma empresa antes de incluir colaboradores." : "Nenhuma empresa vinculada ao seu usuário."}
            >
              {usuario.perfil === "ADMIN" && (
                <Button asChild className="mt-2">
                  <Link href="/empresas">
                    <Plus /> Cadastrar empresa
                  </Link>
                </Button>
              )}
            </EstadoVazio>
          ) : (
            <EstadoVazio icone={Users} titulo="Nenhum funcionário cadastrado ainda">
              {podeAdmitir && (
                <Button asChild className="mt-2">
                  <Link href={comEmpresa("/colaboradores/novo", selecionada)}>
                    <Plus /> Cadastrar colaborador
                  </Link>
                </Button>
              )}
            </EstadoVazio>
          )}
        </div>
      ) : (
        <Card className="gap-0 py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Colaborador</TableHead>
                {escopo.todas && <TableHead className="hidden lg:table-cell">Empresa</TableHead>}
                <TableHead className="hidden md:table-cell">CPF</TableHead>
                <TableHead className="hidden sm:table-cell">Admissão</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {colaboradores.map((c) => {
                const exp = c.situacao === "EXPERIENCIA" ? fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2) : null;
                const proximoFim = exp ? (exp.fim1 >= dataHoje || !exp.fim2 ? exp.fim1 : exp.fim2) : null;
                return (
                  <TableRow key={c.id} className="relative">
                    <TableCell className="pl-4">
                      <Link
                        href={comEmpresa(`/colaboradores/${c.id}`, selecionada)}
                        className="font-medium after:absolute after:inset-0 hover:underline"
                      >
                        {c.nome}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {c.matricula && <span className="tabular">{c.matricula} · </span>}
                        {c.cargo}
                        {c.departamento && ` · ${c.departamento}`}
                      </div>
                    </TableCell>
                    {escopo.todas && (
                      <TableCell className="hidden text-sm lg:table-cell">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: c.empresa.corAba }} />
                          {c.empresa.nomeFantasia}
                        </span>
                      </TableCell>
                    )}
                    <TableCell className="tabular hidden text-sm text-muted-foreground md:table-cell">{mascararCpf(c.cpf)}</TableCell>
                    <TableCell className="tabular hidden text-sm sm:table-cell">{formatarData(c.dataAdmissao)}</TableCell>
                    <TableCell>
                      <StatusBadge tom={TOM_SITUACAO[c.situacao]}>{ROTULO_SITUACAO[c.situacao]}</StatusBadge>
                      {proximoFim && (
                        <div className="tabular mt-1 text-xs text-muted-foreground">
                          {proximoFim === exp!.fim1 ? "1º período" : "Prorrogação"} até {formatarData(proximoFim)}
                        </div>
                      )}
                      {c.situacao === "DESLIGADO" && c.dataDesligamento && (
                        <div className="tabular mt-1 text-xs text-muted-foreground">em {formatarData(c.dataDesligamento)}</div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {paginas > 1 && (
            <nav aria-label="Paginação" className="flex items-center justify-between border-t px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                Página {pagina} de {paginas}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" asChild={pagina > 1} disabled={pagina <= 1}>
                  {pagina > 1 ? (
                    <Link href={linkPagina(pagina - 1)}>
                      <ChevronLeft /> Anterior
                    </Link>
                  ) : (
                    <span>
                      <ChevronLeft /> Anterior
                    </span>
                  )}
                </Button>
                <Button variant="outline" size="sm" asChild={pagina < paginas} disabled={pagina >= paginas}>
                  {pagina < paginas ? (
                    <Link href={linkPagina(pagina + 1)}>
                      Próxima <ChevronRight />
                    </Link>
                  ) : (
                    <span>
                      Próxima <ChevronRight />
                    </span>
                  )}
                </Button>
              </div>
            </nav>
          )}
        </Card>
      )}
    </>
  );
}
