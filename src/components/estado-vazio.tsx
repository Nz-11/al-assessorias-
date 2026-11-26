import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Estado vazio padrão das listas. */
export function EstadoVazio({
  icone: Icone,
  titulo,
  descricao,
  className,
  children,
}: {
  icone: LucideIcon;
  titulo: string;
  descricao?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-6 py-14 text-center", className)}>
      <Icone className="size-8 text-muted-foreground" />
      <p className="font-medium">{titulo}</p>
      {descricao && <p className="max-w-sm text-sm text-muted-foreground">{descricao}</p>}
      {children}
    </div>
  );
}

/** Aviso de contexto (estrutura pendente, configuração ausente etc.). */
export function Aviso({
  icone: Icone,
  titulo,
  tom = "atencao",
  children,
}: {
  icone: LucideIcon;
  titulo: string;
  tom?: "atencao" | "info" | "critico";
  children?: React.ReactNode;
}) {
  const cores = {
    atencao: "border-atencao/30 bg-atencao-bg [&>svg]:text-atencao",
    info: "border-info/30 bg-info-bg [&>svg]:text-info",
    critico: "border-critico/30 bg-critico-bg [&>svg]:text-critico",
  }[tom];
  return (
    <div className={cn("mb-6 flex gap-3 rounded-xl border px-4 py-3 text-sm", cores)}>
      <Icone className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p className="font-medium">{titulo}</p>
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
