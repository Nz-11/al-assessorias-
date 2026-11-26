"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/** Campo de busca que grava ?busca= na URL com espera curta entre teclas. */
export function BuscaUrl({ placeholder, rotulo, parametro = "busca" }: { placeholder: string; rotulo: string; parametro?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pendente, iniciar] = useTransition();
  const naUrl = params.get(parametro) ?? "";
  const [texto, setTexto] = useState(naUrl);

  useEffect(() => {
    if (texto.trim() === naUrl) return;
    const t = setTimeout(() => {
      const q = new URLSearchParams(params.toString());
      if (texto.trim()) q.set(parametro, texto.trim());
      else q.delete(parametro);
      iniciar(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto]);

  return (
    <div className="relative min-w-56 flex-1 sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={placeholder} aria-label={rotulo} className="pl-8" />
      {pendente && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-label="Atualizando" />}
    </div>
  );
}
