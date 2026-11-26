import Link from "next/link";
import { cn } from "@/lib/utils";

/** Filtro em pílulas por link (estado na URL). */
export function Segmentos({
  opcoes,
  ativo,
  link,
  rotulo,
}: {
  opcoes: readonly { valor: string; rotulo: string; contagem?: number }[];
  ativo: string;
  link: (valor: string) => string;
  rotulo: string;
}) {
  return (
    <nav aria-label={rotulo} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {opcoes.map((o) => (
        <Link
          key={o.valor || "todos"}
          href={link(o.valor)}
          scroll={false}
          aria-current={o.valor === ativo ? "true" : undefined}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            o.valor === ativo ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.rotulo}
          {o.contagem !== undefined && <span className="tabular ml-1 text-muted-foreground">{o.contagem}</span>}
        </Link>
      ))}
    </nav>
  );
}
