import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { obterColaborador } from "@/lib/dal/colaboradores";
import { paraIso } from "@/lib/datas";
import { comEmpresa } from "@/lib/empresa-param";
import { ROTULO_SITUACAO } from "@/lib/rotulos";
import { formatarCpf } from "@/lib/validacao/documentos";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FormColaborador } from "../../form-colaborador";

export const metadata: Metadata = { title: "Editar colaborador" };

export default async function Pagina({ params, searchParams }: PageProps<"/colaboradores/[id]/editar">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { id } = await params;
  const { empresa } = await searchParams;
  const c = await obterColaborador(usuario, id);
  if (!c) notFound();

  const empresaParam = (Array.isArray(empresa) ? empresa[0] : empresa) ?? c.empresaId;
  const voltar = comEmpresa(`/colaboradores/${c.id}`, empresaParam);
  if (c.situacao === "DESLIGADO") redirect(voltar);

  const controlada = c.situacao !== "ATIVO" && c.situacao !== "EXPERIENCIA";

  return (
    <>
      <Link href={voltar} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {c.nome}
      </Link>
      <CabecalhoPagina titulo="Editar colaborador" descricao={`${c.empresa.nomeFantasia} · admitido como ${c.cargo}`} />
      <FormColaborador
        empresaParam={empresaParam}
        voltarPara={voltar}
        situacaoBloqueada={controlada ? ROTULO_SITUACAO[c.situacao] : undefined}
        empresas={[{ id: c.empresa.id, nomeFantasia: c.empresa.nomeFantasia, jornadaPadrao: c.empresa.jornadaPadrao, jornadaSemanalMin: c.empresa.jornadaSemanalMin }]}
        valores={{
          id: c.id,
          empresaId: c.empresaId,
          matricula: c.matricula ?? "",
          nome: c.nome,
          cpf: formatarCpf(c.cpf),
          rg: c.rg ?? "",
          dataNascimento: paraIso(c.dataNascimento),
          sexo: (c.sexo as "F" | "M" | null) ?? "",
          email: c.email ?? "",
          telefone: c.telefone ?? "",
          endereco: c.endereco ?? "",
          pis: c.pis ?? "",
          cargo: c.cargo,
          cbo: c.cbo ?? "",
          departamento: c.departamento ?? "",
          salario: Number(c.salario).toLocaleString("pt-BR", { minimumFractionDigits: 2 }),
          dataAdmissao: paraIso(c.dataAdmissao),
          jornada: c.jornada,
          jornadaSemanalHoras: String(c.jornadaSemanalMin / 60).replace(".", ","),
          emExperiencia: c.situacao === "EXPERIENCIA",
          diasExperiencia1: c.diasExperiencia1,
          diasExperiencia2: c.diasExperiencia2,
        }}
      />
    </>
  );
}
