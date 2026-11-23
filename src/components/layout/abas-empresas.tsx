"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { PARAM_EMPRESA, TODAS } from "@/lib/empresa-param";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type AbaEmpresa = { id: string; nome: string; cor: string; urgentes: number };

/**
 * Destino ao trocar de empresa: mesmo módulo, sem filtros nem registro aberto.
 * Ex.: /colaboradores/abc/editar?busca=x → /colaboradores?empresa=<nova>
 * (o registro aberto pertence à empresa anterior e os filtros não fazem sentido na nova).
 */
function destino(pathname: string, empresaId: string) {
  const modulo = "/" + (pathname.split("/").filter(Boolean)[0] ?? "visao-geral");
  return `${modulo}?${PARAM_EMPRESA}=${encodeURIComponent(empresaId)}`;
}

function Contador({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span
      className="tabular rounded-full bg-critico-bg px-1.5 text-xs font-semibold text-critico"
      title={`${n} prazo(s) vencido(s) ou vencendo em até 3 dias`}
    >
      {n}
    </span>
  );
}

/**
 * Seletor de empresa: abas a partir de 640px, lista suspensa no celular.
 * A URL (?empresa=) é a fonte da verdade; o proxy guarda a última escolha em cookie.
 */
export function AbasEmpresas({
  abas,
  totalUrgentes,
  mostrarTodas,
  padrao,
}: {
  abas: AbaEmpresa[];
  totalUrgentes: number;
  mostrarTodas: boolean;
  padrao: string;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const lista: AbaEmpresa[] = [
    ...(mostrarTodas ? [{ id: TODAS, nome: "Todas as empresas", cor: "", urgentes: totalUrgentes }] : []),
    ...abas,
  ];

  const pedida = params.get(PARAM_EMPRESA) ?? padrao;
  const valida = lista.some((a) => a.id === pedida);
  const atual = valida ? pedida : lista.some((a) => a.id === padrao) ? padrao : lista[0]?.id;

  const refs = useRef<Map<string, HTMLAnchorElement>>(new Map());

  // Mantém a aba ativa visível quando há muitas empresas.
  useEffect(() => {
    refs.current.get(atual)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [atual]);

  // Navegação por teclado no padrão WAI-ARIA de abas (setas, Home, End).
  function aoTeclar(e: React.KeyboardEvent, indice: number) {
    let alvo = -1;
    if (e.key === "ArrowRight") alvo = (indice + 1) % lista.length;
    else if (e.key === "ArrowLeft") alvo = (indice - 1 + lista.length) % lista.length;
    else if (e.key === "Home") alvo = 0;
    else if (e.key === "End") alvo = lista.length - 1;
    if (alvo < 0) return;
    e.preventDefault();
    refs.current.get(lista[alvo].id)?.focus();
  }

  return (
    <>
      {/* Celular: lista suspensa */}
      <div className="pb-3 sm:hidden">
        <Select value={atual} onValueChange={(id) => router.push(destino(pathname, id))}>
          <SelectTrigger className="w-full" aria-label="Empresa selecionada">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {lista.map((aba) => (
              <SelectItem key={aba.id} value={aba.id}>
                <span className="flex items-center gap-2">
                  {aba.cor && <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: aba.cor }} />}
                  {aba.nome}
                  <Contador n={aba.urgentes} />
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Telas maiores: abas */}
      <div role="tablist" aria-label="Empresas" className="-mb-px hidden gap-1 overflow-x-auto sm:flex">
        {lista.map((aba, i) => {
          const ativa = aba.id === atual;
          return (
            <Link
              key={aba.id}
              ref={(el) => {
                if (el) refs.current.set(aba.id, el);
                else refs.current.delete(aba.id);
              }}
              role="tab"
              aria-selected={ativa}
              tabIndex={ativa ? 0 : -1}
              onKeyDown={(e) => aoTeclar(e, i)}
              href={destino(pathname, aba.id)}
              className={cn(
                "group flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors",
                "focus-visible:rounded-t-md focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
                ativa
                  ? "border-primary font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {aba.cor && <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: aba.cor }} />}
              {aba.nome}
              <Contador n={aba.urgentes} />
            </Link>
          );
        })}
      </div>
    </>
  );
}
