import Link from "next/link";
import { DatabaseZap } from "lucide-react";
import { comEmpresa } from "@/lib/empresa-param";
import { cn } from "@/lib/utils";

const AREAS = [
  { chave: "gestao", href: "/financeiro", rotulo: "Gestão financeira" },
  { chave: "conciliacao", href: "/financeiro/conciliacao", rotulo: "Conciliação bancária" },
  { chave: "notas", href: "/financeiro/notas", rotulo: "Notas fiscais" },
  { chave: "cadastros", href: "/financeiro/cadastros", rotulo: "Contas e cadastros" },
] as const;

/** Navegação entre as áreas do Financeiro (preserva a empresa selecionada). */
export function NavegacaoFinanceiro({ ativa, empresa }: { ativa: (typeof AREAS)[number]["chave"]; empresa: string | null }) {
  return (
    <nav aria-label="Áreas do Financeiro" className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b">
      {AREAS.map((a) => (
        <Link
          key={a.chave}
          href={comEmpresa(a.href, empresa)}
          aria-current={a.chave === ativa ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
            a.chave === ativa ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}

/** Aviso padrão quando a área depende da migration de conciliação/notas. */
export function AvisoEstruturaCompleta({ area }: { area: string }) {
  return (
    <div className="mb-6 flex gap-3 rounded-xl border border-atencao/30 bg-atencao-bg px-4 py-3 text-sm">
      <DatabaseZap className="mt-0.5 size-4 shrink-0 text-atencao" />
      <div className="space-y-1">
        <p className="font-medium">Estrutura do banco pendente</p>
        <p className="text-muted-foreground">
          {area} está pronta, mas as tabelas ainda não existem neste banco. A migration
          <code className="mx-1 rounded bg-muted px-1 py-0.5 text-xs">20261124020000_financeiro_conciliacao_notas</code>
          foi preparada e aguarda autorização para ser aplicada. Nada pode ser gravado aqui até lá.
        </p>
      </div>
    </div>
  );
}
