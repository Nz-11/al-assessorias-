import "server-only";
import { db } from "@/lib/db";
import { podeAcessarEmpresa } from "@/lib/escopo";
import type { UsuarioAtual } from "@/lib/sessao";

type Doc = { empresaId: string; colaboradorId: string | null };

/**
 * Quem pode receber um pedido de assinatura deste documento: usuários Cliente ativos da empresa e,
 * se o documento é de um colaborador, o login dele (perfil Colaborador). A equipe não assina por aqui.
 */
export async function signatariosPossiveis(doc: Doc): Promise<{ id: string; nome: string; email: string; perfil: "CLIENTE" | "COLABORADOR" }[]> {
  const clientes = await db.usuario.findMany({
    where: { ativo: true, perfil: "CLIENTE", empresas: { some: { empresaId: doc.empresaId } } },
    select: { id: true, nome: true, email: true },
    orderBy: { nome: "asc" },
  });
  let colaborador: { id: string; nome: string; email: string }[] = [];
  if (doc.colaboradorId) {
    try {
      const v = await db.usuarioColaborador.findUnique({
        where: { colaboradorId: doc.colaboradorId },
        select: { colaborador: { select: { situacao: true } }, usuario: { select: { id: true, nome: true, email: true, ativo: true, perfil: true } } },
      });
      if (v && v.usuario.ativo && v.usuario.perfil === "COLABORADOR" && v.colaborador.situacao !== "DESLIGADO") colaborador = [{ id: v.usuario.id, nome: v.usuario.nome, email: v.usuario.email }];
    } catch {
      colaborador = []; // perfil Colaborador ainda sem migration
    }
  }
  return [...colaborador.map((u) => ({ ...u, perfil: "COLABORADOR" as const })), ...clientes.map((u) => ({ ...u, perfil: "CLIENTE" as const }))];
}

/** O signatário continua autorizado a ver e assinar o documento (o vínculo pode ter mudado). */
export async function podeAssinarDocumento(usuario: UsuarioAtual, doc: Doc): Promise<boolean> {
  if (usuario.perfil === "CLIENTE") return podeAcessarEmpresa(usuario, doc.empresaId);
  if (usuario.perfil === "COLABORADOR") return !!usuario.colaborador && !!doc.colaboradorId && usuario.colaborador.id === doc.colaboradorId;
  return false;
}
