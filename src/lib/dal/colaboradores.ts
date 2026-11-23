import "server-only";
import { db } from "@/lib/db";
import { podeAcessarEmpresa } from "@/lib/escopo";
import type { UsuarioAtual } from "@/lib/sessao";

/** Colaborador com checagem de acesso à empresa. null = não existe ou fora do acesso. */
export async function obterColaborador(usuario: UsuarioAtual, id: string) {
  const c = await db.colaborador.findUnique({
    where: { id },
    include: {
      empresa: { select: { id: true, nomeFantasia: true, corAba: true, ativa: true, jornadaPadrao: true, jornadaSemanalMin: true } },
      dependentes: { orderBy: { dataNascimento: "asc" } },
      historico: { orderBy: [{ data: "desc" }, { criadoEm: "desc" }] },
      afastamentos: { where: { retornoEfetivo: null }, orderBy: { inicio: "desc" }, take: 1 },
    },
  });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) return null;
  return c;
}

/** Outros vínculos (anteriores ou em outras empresas do acesso) com o mesmo CPF. */
export async function outrosVinculos(usuario: UsuarioAtual, cpf: string, excetoId: string) {
  const lista = await db.colaborador.findMany({
    where: { cpf, NOT: { id: excetoId } },
    select: { id: true, empresaId: true, cargo: true, situacao: true, dataAdmissao: true, dataDesligamento: true, empresa: { select: { nomeFantasia: true } } },
    orderBy: { dataAdmissao: "desc" },
  });
  const visiveis = [];
  for (const v of lista) if (await podeAcessarEmpresa(usuario, v.empresaId)) visiveis.push(v);
  return visiveis;
}
