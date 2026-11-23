import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { db } from "@/lib/db";
import { obterColaborador } from "@/lib/dal/colaboradores";
import { formatarData, paraIso } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { formatarCpf } from "@/lib/validacao/documentos";
import type { DadosColaborador } from "@/lib/validacao/cadastros";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FormColaborador } from "../form-colaborador";

export const metadata: Metadata = { title: "Novo colaborador" };

export default async function Pagina({ searchParams }: PageProps<"/colaboradores/novo">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { empresa, readmitir } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const voltar = comEmpresa("/colaboradores", selecionada);

  const empresas = await db.empresa.findMany({
    where: { id: { in: escopo.empresas.map((e) => e.id) }, ativa: true },
    select: { id: true, nomeFantasia: true, jornadaPadrao: true, jornadaSemanalMin: true },
    orderBy: { nomeFantasia: "asc" },
  });

  // Readmissão: parte dos dados pessoais do vínculo encerrado.
  const idAnterior = Array.isArray(readmitir) ? readmitir[0] : readmitir;
  const anterior = idAnterior ? await obterColaborador(usuario, idAnterior) : null;
  const readmissao = anterior?.situacao === "DESLIGADO" ? anterior : null;

  const empresaInicial = readmissao?.empresaId ?? escopo.empresaId ?? (empresas.length === 1 ? empresas[0].id : "");
  const emp = empresas.find((e) => e.id === empresaInicial);

  const valores: DadosColaborador = {
    empresaId: emp ? emp.id : "",
    matricula: "",
    nome: readmissao?.nome ?? "",
    cpf: readmissao ? formatarCpf(readmissao.cpf) : "",
    rg: readmissao?.rg ?? "",
    dataNascimento: paraIso(readmissao?.dataNascimento),
    sexo: (readmissao?.sexo as "F" | "M" | null) ?? "",
    email: readmissao?.email ?? "",
    telefone: readmissao?.telefone ?? "",
    endereco: readmissao?.endereco ?? "",
    pis: readmissao?.pis ?? "",
    cargo: readmissao?.cargo ?? "",
    cbo: readmissao?.cbo ?? "",
    departamento: readmissao?.departamento ?? "",
    salario: "",
    dataAdmissao: "",
    jornada: emp?.jornadaPadrao ?? "",
    jornadaSemanalHoras: emp ? String(emp.jornadaSemanalMin / 60).replace(".", ",") : "44",
    emExperiencia: true,
    diasExperiencia1: 45,
    diasExperiencia2: 45,
  };

  return (
    <>
      <Link href={voltar} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Colaboradores
      </Link>
      <CabecalhoPagina
        titulo={readmissao ? "Readmissão" : "Novo colaborador"}
        descricao={
          readmissao
            ? `Novo vínculo para ${readmissao.nome} — o anterior foi encerrado em ${formatarData(readmissao.dataDesligamento)}.`
            : "Cadastro direto do vínculo. O fluxo completo com checklist chega no módulo Admissões."
        }
      />
      {empresas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma empresa ativa no seu acesso.</p>
      ) : (
        <FormColaborador valores={valores} empresas={empresas} voltarPara={voltar} empresaParam={selecionada} />
      )}
    </>
  );
}
