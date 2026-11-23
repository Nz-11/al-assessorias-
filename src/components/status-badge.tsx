import { cn } from "@/lib/utils";

export type Tom = "ok" | "atencao" | "critico" | "info" | "neutro";

const ESTILOS: Record<Tom, string> = {
  ok: "bg-ok-bg text-ok",
  atencao: "bg-atencao-bg text-atencao",
  critico: "bg-critico-bg text-critico",
  info: "bg-info-bg text-info",
  neutro: "bg-muted text-muted-foreground",
};

const PONTO: Record<Tom, string> = {
  ok: "bg-ok",
  atencao: "bg-atencao",
  critico: "bg-critico",
  info: "bg-info",
  neutro: "bg-muted-foreground",
};

/** Etiqueta de status colorida (ok / atenção / crítico). */
export function StatusBadge({ tom, children, className }: { tom: Tom; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        ESTILOS[tom],
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", PONTO[tom])} />
      {children}
    </span>
  );
}
