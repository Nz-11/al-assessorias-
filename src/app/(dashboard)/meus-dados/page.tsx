import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { exigirColaborador } from "@/lib/sessao";
import { db } from "@/lib/db";
import { formatarData, formatarMoeda, hoje, somarDias } from "@/lib/datas";
import { mascararCpf } from "@/lib/validacao/documentos";
import { ROTULO_PARENTESCO, ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/rotulos";
import { ROTULO_STATUS_FERIAS, ROTULO_TIPO_AFASTAMENTO, TOM_STATUS_FERIAS } from "@/lib/ferias";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Meus dados" };

/** Área do perfil COLABORADOR: somente leitura e somente o próprio cadastro. */
export default async function Pagina() {
  const usuario = await exigirColaborador();
  const c = await db.colaborador.findUnique({
    where: { id: usuario.colaborador.id },
    select: {
      nome: true,
      matricula: true,
      cpf: true,
      dataNascimento: true,
      email: true,
      telefone: true,
      endereco: true,
      cargo: true,
      departamento: true,
      salario: true,
      dataAdmissao: true,
      jornada: true,
      situacao: true,
      empresa: { select: { nomeFantasia: true, corAba: true } },
      dependentes: { select: { id: true, nome: true, parentesco: true, dataNascimento: true }, orderBy: { nome: "asc" } },
      periodosAquisitivos: { select: { id: true, inicio: true, fim: true, limiteConcessivo: true, diasDireito: true }, orderBy: { inicio: "desc" }, take: 4 },
      ferias: {
        where: { status: { not: "CANCELADA" } },
        select: { id: true, inicio: true, dias: true, diasAbono: true, status: true },
        orderBy: { inicio: "desc" },
        take: 10,
      },
      // CID e CAT ficam de fora (dados sensíveis tratados pelo DP).
      afastamentos: { select: { id: true, tipo: true, inicio: true, retornoPrevisto: true, retornoEfetivo: true }, orderBy: { inicio: "desc" }, take: 10 },
    },
  });
  // O vínculo mudou entre a sessão e a consulta (troca de empresa ou exclusão).
  if (!c) notFound();
  const dataHoje = hoje();

  return (
    <>
      <CabecalhoPagina
        titulo={
          <span className="flex flex-wrap items-center gap-2.5">
            {c.nome}
            <StatusBadge tom={TOM_SITUACAO[c.situacao]}>{ROTULO_SITUACAO[c.situacao]}</StatusBadge>
          </span>
        }
        descricao={
          <span className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: c.empresa.corAba }} />
            {c.empresa.nomeFantasia} · {c.cargo}
          </span>
        }
        acoes={
          <Button asChild variant="outline">
            <Link href="/solicitacoes">
              <MessageSquare /> Minhas solicitações
            </Link>
          </Button>
        }
      />

      <p className="mb-6 text-sm text-muted-foreground">
        Algum dado errado ou desatualizado? Abra uma solicitação ao Departamento Pessoal pedindo a correção.
      </p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dados pessoais</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <Item rotulo="CPF">{mascararCpf(c.cpf)}</Item>
              <Item rotulo="Nascimento">{c.dataNascimento ? formatarData(c.dataNascimento) : null}</Item>
              <Item rotulo="E-mail">{c.email}</Item>
              <Item rotulo="Telefone">{c.telefone}</Item>
              <div className="col-span-2">
                <Item rotulo="Endereço">{c.endereco}</Item>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Contrato</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <Item rotulo="Matrícula">{c.matricula}</Item>
              <Item rotulo="Admissão">{formatarData(c.dataAdmissao)}</Item>
              <Item rotulo="Cargo">{c.cargo}</Item>
              <Item rotulo="Departamento">{c.departamento}</Item>
              <Item rotulo="Jornada">{c.jornada}</Item>
              <Item rotulo="Salário">{formatarMoeda(c.salario)}</Item>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Férias</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {c.ferias.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma férias programada ou registrada.</p>
            ) : (
              <ul className="divide-y text-sm">
                {c.ferias.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {formatarData(f.inicio)} a {formatarData(somarDias(f.inicio, f.dias - 1))}
                      <span className="block text-xs text-muted-foreground">
                        {f.dias} dias{f.diasAbono ? ` · ${f.diasAbono} dias vendidos (abono)` : ""}
                      </span>
                    </span>
                    <StatusBadge tom={TOM_STATUS_FERIAS[f.status]}>{ROTULO_STATUS_FERIAS[f.status]}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
            {c.periodosAquisitivos.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Períodos aquisitivos</p>
                <ul className="space-y-1 text-sm">
                  {c.periodosAquisitivos.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {formatarData(p.inicio)} a {formatarData(p.fim)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {p.diasDireito} dias · gozar até {formatarData(p.limiteConcessivo)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Afastamentos</CardTitle>
          </CardHeader>
          <CardContent>
            {c.afastamentos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum afastamento registrado.</p>
            ) : (
              <ul className="divide-y text-sm">
                {c.afastamentos.map((a) => {
                  const emCurso = !a.retornoEfetivo && a.inicio <= dataHoje;
                  return (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        {ROTULO_TIPO_AFASTAMENTO[a.tipo]}
                        <span className="block text-xs text-muted-foreground">
                          Desde {formatarData(a.inicio)}
                          {a.retornoEfetivo
                            ? ` · retorno em ${formatarData(a.retornoEfetivo)}`
                            : a.retornoPrevisto
                              ? ` · retorno previsto ${formatarData(a.retornoPrevisto)}`
                              : ""}
                        </span>
                      </span>
                      {emCurso && <StatusBadge tom="atencao">Em curso</StatusBadge>}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {c.dependentes.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dependentes</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {c.dependentes.map((d) => (
                  <li key={d.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{d.nome}</span>
                    <span className="text-xs text-muted-foreground">
                      {ROTULO_PARENTESCO[d.parentesco]} · {formatarData(d.dataNascimento)}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="break-words">{children || "—"}</dd>
    </div>
  );
}
