"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import type { ItemMenu } from "@/lib/perfis";
import { PARAM_EMPRESA } from "@/lib/empresa-param";
import { ICONES_MENU } from "./icones";

/** Lista de navegação. Preserva ?empresa= ao trocar de módulo. */
export function MenuLateral({ itens, aoNavegar }: { itens: ItemMenu[]; aoNavegar?: () => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const empresa = params.get(PARAM_EMPRESA);

  return (
    <nav aria-label="Menu principal" className="flex flex-col gap-0.5">
      {itens.map((item) => {
        const Icone = ICONES_MENU[item.icone];
        const ativo = pathname === item.href || pathname.startsWith(item.href + "/");
        const href = empresa ? `${item.href}?${PARAM_EMPRESA}=${encodeURIComponent(empresa)}` : item.href;
        return (
          <Link
            key={item.href}
            href={href}
            onClick={aoNavegar}
            aria-current={ativo ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
              "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              ativo && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
            )}
          >
            {Icone && (
              <Icone className={cn("size-4 shrink-0", ativo ? "text-sidebar-primary" : "opacity-75")} />
            )}
            <span className="truncate">{item.rotulo}</span>
          </Link>
        );
      })}
    </nav>
  );
}
