import "server-only";
import { db } from "@/lib/db";
import { formatarDataHora } from "@/lib/datas";

type Json = Record<string, unknown> | null;

const ACAO: Record<string, string> = { CRIAR: "Criado", ATUALIZAR: "Atualizado", STATUS: "Situação alterada", EXCLUIR: "Removido", LOGIN: "Acesso", DOWNLOAD: "Arquivo baixado", ACESSO_NEGADO: "Acesso negado" };

/** Texto legível de uma entrada de auditoria. `rotulos` traduz valores de etapa/status. */
function descrever(acao: string, antes: Json, depois: Json, rotulos: Record<string, string>): string {
  const r = (v: unknown) => (typeof v === "string" ? (rotulos[v] ?? v) : String(v));
  for (const campo of ["etapa", "status"]) {
    if (depois && campo in depois) {
      const de = antes?.[campo];
      const texto = de ? `${r(de)} → ${r(depois[campo])}` : r(depois[campo]);
      const motivo = typeof depois.motivo === "string" ? ` · Motivo: ${depois.motivo}` : "";
      return `${texto}${motivo}`;
    }
  }
  if (depois && "item" in depois) return `Checklist: “${depois.item}” ${depois.feito ? "concluído" : "desmarcado"}`;
  if (depois && "itemIncluido" in depois) return `Item incluído: “${depois.itemIncluido}”`;
  if (depois && typeof depois.descricao === "string" && acao === "ATUALIZAR") return depois.descricao;
  return ACAO[acao] ?? acao;
}

/** Linha do tempo a partir da auditoria de uma entidade. */
export async function HistoricoAuditoria({ entidade, entidadeId, rotulos = {} }: { entidade: string; entidadeId: string; rotulos?: Record<string, string> }) {
  const logs = await db.auditLog.findMany({
    where: { entidade, entidadeId },
    orderBy: { criadoEm: "desc" },
    take: 100,
    select: { id: true, acao: true, antes: true, depois: true, criadoEm: true, usuario: { select: { nome: true } } },
  });
  if (logs.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Sem eventos registrados.</p>;
  return (
    <ol className="relative space-y-4 border-l pl-5">
      {logs.map((l) => (
        <li key={l.id} className="relative">
          <span aria-hidden className="absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full border-2 border-background bg-primary" />
          <p className="text-xs text-muted-foreground">
            <span className="tabular">{formatarDataHora(l.criadoEm)}</span> · {l.usuario?.nome ?? "Sistema"}
          </p>
          <p className="text-sm">{descrever(l.acao, l.antes as Json, l.depois as Json, rotulos)}</p>
        </li>
      ))}
    </ol>
  );
}
