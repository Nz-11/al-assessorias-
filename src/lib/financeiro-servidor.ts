import "server-only";
import { revalidatePath } from "next/cache";
import { ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { estruturaFinanceira, MSG_ESTRUTURA_COMPLETA } from "@/lib/dal/financeiro";
import type { UsuarioAtual } from "@/lib/sessao";

export const EQUIPE = ["ADMIN", "ANALISTA"] as const;

/** Bloqueia a ação enquanto a migration de conciliação/notas não existir no banco. */
export async function exigirEstruturaCompleta() {
  if (!(await estruturaFinanceira()).completa) throw new ErroNegocio(MSG_ESTRUTURA_COMPLETA);
}

export async function exigirEmpresaAtiva(usuario: UsuarioAtual, empresaId: string) {
  if (!(await podeAcessarEmpresa(usuario, empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const e = await db.empresa.findUnique({ where: { id: empresaId }, select: { ativa: true } });
  if (!e?.ativa) throw new ErroNegocio("Empresa inativa ou inexistente.");
}

export async function contaDoUsuario(usuario: UsuarioAtual, contaId: string) {
  const c = await db.contaBancaria.findUnique({ where: { id: contaId } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Conta bancária não encontrada.");
  return c;
}

export function revalidarFinanceiro() {
  revalidatePath("/financeiro", "layout");
  revalidatePath("/calendario");
}

export function eUnico(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}
