import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { comEmpresa } from "@/lib/empresa-param";
import { mesIso, mesmoMes, rotuloMes, somarMeses, type Mes } from "@/lib/periodo";
import { Button } from "@/components/ui/button";

/** Navegação entre meses por link (?mes=AAAA-MM), preservando a empresa e filtros extras. */
export function NavegacaoMes({
  caminho,
  empresa,
  mes,
  atual,
  extras,
}: {
  caminho: string;
  empresa: string | null;
  mes: Mes;
  atual: Mes;
  extras?: Record<string, string | undefined>;
}) {
  const link = (m: Mes) => comEmpresa(caminho, empresa, { ...extras, mes: mesmoMes(m, atual) ? undefined : mesIso(m) });
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" asChild>
        <Link href={link(somarMeses(mes, -1))} aria-label="Mês anterior" scroll={false}>
          <ChevronLeft />
        </Link>
      </Button>
      <span className="min-w-40 px-1 text-center text-sm font-medium" aria-live="polite">
        {rotuloMes(mes)}
      </span>
      <Button variant="outline" size="icon" asChild>
        <Link href={link(somarMeses(mes, 1))} aria-label="Próximo mês" scroll={false}>
          <ChevronRight />
        </Link>
      </Button>
      {!mesmoMes(mes, atual) && (
        <Button variant="ghost" size="sm" asChild className="ml-1">
          <Link href={link(atual)} scroll={false}>
            Mês atual
          </Link>
        </Button>
      )}
    </div>
  );
}
