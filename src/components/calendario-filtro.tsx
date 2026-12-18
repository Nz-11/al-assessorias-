"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Popover } from "radix-ui";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (a: number, m: number, d: number) => `${a}-${pad(m + 1)}-${pad(d)}`;
const br = (v: string) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "");

/**
 * Botão com calendário para escolher o dia (ou o período) do filtro.
 * Um clique escolhe um dia; um segundo clique em outro dia forma o período.
 * Grava ?de= e ?ate= na URL, preservando os demais filtros.
 */
export function CalendarioFiltro({
  de,
  ate,
  hojeIso,
  limpar = [],
  rotuloAria = "Filtrar por data de vencimento",
}: {
  de: string;
  ate: string;
  hojeIso: string;
  /** Parâmetros removidos da URL ao aplicar (ex.: mes). */
  limpar?: string[];
  rotuloAria?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pendente, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const base = de || hojeIso;
  const [ano, setAno] = useState(Number(base.slice(0, 4)));
  const [mes, setMes] = useState(Number(base.slice(5, 7)) - 1);
  const [inicio, setInicio] = useState(de);
  const [fim, setFim] = useState(ate);

  function abrir(v: boolean) {
    setAberto(v);
    if (v) {
      setInicio(de);
      setFim(ate);
      const b = de || hojeIso;
      setAno(Number(b.slice(0, 4)));
      setMes(Number(b.slice(5, 7)) - 1);
    }
  }

  function mudarMes(n: number) {
    const d = new Date(Date.UTC(ano, mes + n, 1));
    setAno(d.getUTCFullYear());
    setMes(d.getUTCMonth());
  }

  function clicar(dia: string) {
    // Sem seleção, ou período já completo: começa de novo neste dia
    if (!inicio || (inicio && fim && inicio !== fim)) {
      setInicio(dia);
      setFim(dia);
      return;
    }
    // Já há um dia escolhido: o segundo clique forma o período
    if (dia === inicio) return;
    if (dia < inicio) {
      setFim(inicio);
      setInicio(dia);
    } else setFim(dia);
  }

  function aplicar(novoDe: string, novoAte: string) {
    const q = new URLSearchParams(params.toString());
    if (novoDe) q.set("de", novoDe);
    else q.delete("de");
    if (novoAte) q.set("ate", novoAte);
    else q.delete("ate");
    for (const p of limpar) q.delete(p);
    setAberto(false);
    iniciar(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
  }

  const primeiroDiaSemana = new Date(Date.UTC(ano, mes, 1)).getUTCDay();
  const diasNoMes = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  const celulas: (string | null)[] = [...Array(primeiroDiaSemana).fill(null), ...Array.from({ length: diasNoMes }, (_, i) => iso(ano, mes, i + 1))];

  const rotulo = de && ate ? (de === ate ? br(de) : `${br(de)} a ${br(ate)}`) : de ? `A partir de ${br(de)}` : ate ? `Até ${br(ate)}` : "Escolher data";
  const resumo = inicio ? (fim && fim !== inicio ? `${br(inicio)} a ${br(fim)}` : `Dia ${br(inicio)} · clique em outro dia para um período`) : "Clique no dia desejado";

  return (
    <Popover.Root open={aberto} onOpenChange={abrir}>
      <Popover.Trigger asChild>
        <Button variant={de || ate ? "secondary" : "outline"} aria-label={rotuloAria}>
          {pendente ? <Loader2 className="animate-spin" /> : <CalendarDays />}
          {rotulo}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-50 w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md">
          <div className="mb-2 flex items-center justify-between">
            <Button variant="ghost" size="icon" className="size-7" onClick={() => mudarMes(-1)} aria-label="Mês anterior">
              <ChevronLeft />
            </Button>
            <span className="text-sm font-medium">
              {MESES[mes]} {ano}
            </span>
            <Button variant="ghost" size="icon" className="size-7" onClick={() => mudarMes(1)} aria-label="Próximo mês">
              <ChevronRight />
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {SEMANA.map((s, i) => (
              <span key={i} className="py-1 text-xs text-muted-foreground">
                {s}
              </span>
            ))}
            {celulas.map((d, i) => {
              if (!d) return <span key={`v${i}`} />;
              const fimEf = fim || inicio;
              const ponta = d === inicio || d === fimEf;
              const meio = !!inicio && d > inicio && d < fimEf;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => clicar(d)}
                  aria-pressed={ponta || meio}
                  aria-label={br(d)}
                  className={cn(
                    "h-8 rounded-md text-sm tabular-nums transition-colors hover:bg-muted",
                    d === hojeIso && !ponta && "font-semibold text-primary underline underline-offset-4",
                    meio && "rounded-none bg-primary/15",
                    ponta && "bg-primary text-primary-foreground hover:bg-primary/90",
                  )}
                >
                  {Number(d.slice(8, 10))}
                </button>
              );
            })}
          </div>

          <p className="mt-2 min-h-8 text-xs text-muted-foreground">{resumo}</p>

          <div className="mt-2 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => aplicar("", "")}>
              Limpar
            </Button>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setAno(Number(hojeIso.slice(0, 4)));
                  setMes(Number(hojeIso.slice(5, 7)) - 1);
                  setInicio(hojeIso);
                  setFim(hojeIso);
                }}
              >
                Hoje
              </Button>
              <Button size="sm" disabled={!inicio} onClick={() => aplicar(inicio, fim || inicio)}>
                Filtrar
              </Button>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
