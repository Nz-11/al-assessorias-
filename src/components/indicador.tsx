import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tom } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const COR_ICONE: Partial<Record<Tom, string>> = { ok: "text-ok", critico: "text-critico", atencao: "text-atencao", info: "text-info" };

/** Cartão de indicador: título, valor principal e detalhe. `valor` null = sem dados ("—"). */
export function Indicador({
  titulo,
  valor,
  detalhe,
  icone: Icone,
  tom,
}: {
  titulo: string;
  valor: React.ReactNode | null;
  detalhe?: React.ReactNode;
  icone: LucideIcon;
  tom?: Tom;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{titulo}</CardTitle>
        <Icone className={cn("size-4", (tom && COR_ICONE[tom]) ?? "text-muted-foreground")} />
      </CardHeader>
      <CardContent>
        <div className="tabular text-2xl font-semibold">{valor === null ? "—" : valor}</div>
        {detalhe && <p className="mt-1 text-xs text-muted-foreground">{detalhe}</p>}
      </CardContent>
    </Card>
  );
}
