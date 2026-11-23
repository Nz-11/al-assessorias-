"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROTULO_SITUACAO, SITUACOES } from "@/lib/rotulos";

/** Filtros na URL (?busca=&situacao=&depto=), preservando ?empresa=. Toda mudança volta para a página 1. */
export function FiltrosColaboradores({ departamentos }: { departamentos: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pendente, iniciar] = useTransition();
  const buscaUrl = params.get("busca") ?? "";
  const [busca, setBusca] = useState(buscaUrl);

  function aplicar(mudancas: Record<string, string>) {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    q.delete("pagina");
    iniciar(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
  }

  // Busca com espera curta para não navegar a cada tecla.
  useEffect(() => {
    if (busca === buscaUrl) return;
    const t = setTimeout(() => aplicar({ busca: busca.trim() }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  const situacao = params.get("situacao") ?? "";
  const depto = params.get("depto") ?? "";
  const algum = !!(buscaUrl || situacao || depto);

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-56 flex-1 sm:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Nome, CPF, matrícula ou cargo"
          aria-label="Buscar colaborador"
          className="pl-8"
        />
      </div>
      <Select value={situacao || "ativos"} onValueChange={(v) => aplicar({ situacao: v === "ativos" ? "" : v })}>
        <SelectTrigger className="w-44" aria-label="Situação">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ativos">Vínculos ativos</SelectItem>
          {SITUACOES.map((s) => (
            <SelectItem key={s} value={s}>
              {ROTULO_SITUACAO[s]}
            </SelectItem>
          ))}
          <SelectItem value="todos">Todos (inclui desligados)</SelectItem>
        </SelectContent>
      </Select>
      {departamentos.length > 1 && (
        <Select value={depto || "__todos"} onValueChange={(v) => aplicar({ depto: v === "__todos" ? "" : v })}>
          <SelectTrigger className="w-44" aria-label="Departamento">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__todos">Todos os setores</SelectItem>
            {departamentos.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {algum && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setBusca("");
            aplicar({ busca: "", situacao: "", depto: "" });
          }}
        >
          <X /> Limpar
        </Button>
      )}
      {pendente && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Atualizando" />}
    </div>
  );
}
