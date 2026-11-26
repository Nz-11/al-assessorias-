import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { situacaoFinanceira, type SituacaoFinanceiraNota } from "@/lib/notas";
import { soDigitos } from "@/lib/validacao/documentos";

export type FiltroNotas = {
  de: Date;
  ate: Date;
  tipo?: "ENTRADA" | "SAIDA";
  situacao?: "ATIVA" | "CANCELADA";
  financeiro?: SituacaoFinanceiraNota;
  busca?: string;
};

/** Notas do período (pela emissão), com situação financeira derivada e indício de duplicidade. */
export async function listarNotas(empresaIds: string[], f: FiltroNotas, hoje: Date) {
  const where: Prisma.NotaFiscalWhereInput = { empresaId: { in: empresaIds }, emissao: { gte: f.de, lte: f.ate } };
  if (f.tipo) where.tipo = f.tipo;
  if (f.situacao) where.situacao = f.situacao;
  if (f.busca) {
    const dig = soDigitos(f.busca);
    where.OR = [
      { nomeParte: { contains: f.busca, mode: "insensitive" } },
      ...(dig ? [{ numero: dig }, { cnpjEmitente: { contains: dig } }, { cnpjDestinatario: { contains: dig } }, { chaveAcesso: { contains: dig } }] : []),
    ];
  }
  const notas = await db.notaFiscal.findMany({
    where,
    orderBy: [{ emissao: "desc" }, { numero: "desc" }],
    take: 500,
    include: {
      empresa: { select: { nomeFantasia: true, corAba: true } },
      lancamentos: { select: { id: true, descricao: true, status: true, valor: true, vencimento: true, pagamento: true, tipo: true } },
      arquivos: { select: { id: true, nome: true, tipo: true, tamanhoBytes: true, criadoEm: true }, orderBy: { criadoEm: "asc" } },
    },
  });

  // Indício de duplicidade: outra nota com mesmo emitente e número (qualquer série/modelo),
  // ou mesmo emitente, valor e data de emissão.
  const suspeitas = notas.length
    ? await db.notaFiscal.findMany({
        where: { empresaId: { in: empresaIds }, OR: notas.map((n) => ({ cnpjEmitente: n.cnpjEmitente, OR: [{ numero: n.numero }, { valorTotal: n.valorTotal, emissao: n.emissao }] })) },
        select: { id: true, cnpjEmitente: true, numero: true, valorTotal: true, emissao: true, empresaId: true },
      })
    : [];

  const lista = notas.map((n) => {
    const lancs = n.lancamentos.map((l) => ({ ...l, valor: Number(l.valor) }));
    const fin = situacaoFinanceira({ situacao: n.situacao, valorTotal: Number(n.valorTotal) }, lancs, hoje);
    const possivelDuplicada = suspeitas.some(
      (s) =>
        s.id !== n.id &&
        s.empresaId === n.empresaId &&
        s.cnpjEmitente === n.cnpjEmitente &&
        (s.numero === n.numero || (Number(s.valorTotal) === Number(n.valorTotal) && s.emissao.getTime() === n.emissao.getTime())),
    );
    const lancado = lancs.filter((l) => l.status !== "CANCELADO").reduce((s, l) => s + l.valor, 0);
    return { ...n, valorTotal: Number(n.valorTotal), lancamentos: lancs, financeiro: fin, possivelDuplicada, lancado };
  });
  return f.financeiro ? lista.filter((n) => n.financeiro === f.financeiro) : lista;
}

export type NotaLista = Awaited<ReturnType<typeof listarNotas>>[number];
