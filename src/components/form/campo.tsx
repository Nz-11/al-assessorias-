import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Rótulo + controle + mensagem de erro, no padrão dos formulários do app. */
export function Campo({
  id,
  rotulo,
  erro,
  dica,
  className,
  children,
}: {
  id?: string;
  rotulo: string;
  erro?: string;
  dica?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {erro ? (
        <p className="text-xs text-destructive">{erro}</p>
      ) : dica ? (
        <p className="text-xs text-muted-foreground">{dica}</p>
      ) : null}
    </div>
  );
}

/** Aplica os erros de campo devolvidos por uma Server Action ao react-hook-form. */
export function aplicarErros<T extends string>(
  campos: Record<string, string[]> | undefined,
  setError: (campo: T, erro: { message: string }) => void,
) {
  for (const [campo, msgs] of Object.entries(campos ?? {})) {
    if (msgs?.[0]) setError(campo as T, { message: msgs[0] });
  }
}
