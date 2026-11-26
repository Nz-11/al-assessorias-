"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const TODOS = "__todos";

/** Select que grava a escolha num parâmetro da URL (preserva os demais, inclusive ?empresa=). */
export function FiltroSelect({
  parametro,
  opcoes,
  rotuloTodos,
  rotulo,
  className = "w-56",
  limpar = [],
}: {
  parametro: string;
  opcoes: { valor: string; rotulo: string }[];
  rotuloTodos: string;
  rotulo: string;
  className?: string;
  /** Parâmetros removidos quando este muda (ex.: página). */
  limpar?: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pendente, iniciar] = useTransition();
  const atual = params.get(parametro) ?? "";

  return (
    <span className="inline-flex items-center gap-2">
      <Select
        value={atual && opcoes.some((o) => o.valor === atual) ? atual : TODOS}
        onValueChange={(v) => {
          const q = new URLSearchParams(params.toString());
          if (v === TODOS) q.delete(parametro);
          else q.set(parametro, v);
          for (const p of limpar) q.delete(p);
          iniciar(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
        }}
      >
        <SelectTrigger className={className} aria-label={rotulo}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>{rotuloTodos}</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pendente && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Atualizando" />}
    </span>
  );
}
