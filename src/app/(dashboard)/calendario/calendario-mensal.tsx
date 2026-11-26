"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarX2, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  CATEGORIAS_EVENTO,
  DESCRICAO_CATEGORIA_EVENTO,
  ROTULO_CATEGORIA_EVENTO,
  type CategoriaEvento,
  type EventoCalendario,
} from "@/lib/calendario";

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const COR: Record<CategoriaEvento, { ponto: string; chip: string; barra: string }> = {
  obrigacao: { ponto: "bg-info", chip: "bg-info-bg text-info", barra: "border-l-info" },
  vencimento: { ponto: "bg-atencao", chip: "bg-atencao-bg text-atencao", barra: "border-l-atencao" },
  evento: { ponto: "bg-ok", chip: "bg-ok-bg text-ok", barra: "border-l-ok" },
  feriado: { ponto: "bg-critico", chip: "bg-critico-bg text-critico", barra: "border-l-critico" },
};

const MAX_NO_DIA = 3;

type Props = {
  ano: number;
  mes: number; // 1–12
  hojeIso: string;
  eventos: EventoCalendario[];
};

/** Grade mensal com filtro por categoria e agenda do mês (ou do dia selecionado). */
export function CalendarioMensal({ ano, mes, hojeIso, eventos }: Props) {
  const [ativas, setAtivas] = useState<Set<CategoriaEvento>>(() => new Set(CATEGORIAS_EVENTO));
  const [dia, setDia] = useState<string | null>(null);

  const visiveis = useMemo(() => eventos.filter((e) => ativas.has(e.categoria)), [eventos, ativas]);
  const porDia = useMemo(() => {
    const m = new Map<string, EventoCalendario[]>();
    for (const e of visiveis) m.set(e.data, [...(m.get(e.data) ?? []), e]);
    return m;
  }, [visiveis]);
  const contagem = useMemo(() => {
    const c = Object.fromEntries(CATEGORIAS_EVENTO.map((k) => [k, 0])) as Record<CategoriaEvento, number>;
    for (const e of eventos) c[e.categoria]++;
    return c;
  }, [eventos]);

  const primeiroDiaSemana = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay();
  const totalDias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const celulas: (number | null)[] = [
    ...Array.from({ length: primeiroDiaSemana }, () => null),
    ...Array.from({ length: totalDias }, (_, i) => i + 1),
  ];
  while (celulas.length % 7 !== 0) celulas.push(null);

  const isoDia = (d: number) => `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const agenda = dia ? visiveis.filter((e) => e.data === dia) : visiveis;
  const diasAgenda = [...new Set(agenda.map((e) => e.data))];

  function alternar(c: CategoriaEvento) {
    setAtivas((atual) => {
      const novo = new Set(atual);
      if (novo.has(c)) novo.delete(c);
      else novo.add(c);
      return novo;
    });
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filtrar por categoria" className="flex flex-wrap gap-2">
        {CATEGORIAS_EVENTO.map((c) => {
          const ligada = ativas.has(c);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={ligada}
              title={DESCRICAO_CATEGORIA_EVENTO[c]}
              onClick={() => alternar(c)}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                ligada ? "bg-card text-foreground" : "border-dashed bg-transparent text-muted-foreground line-through opacity-70",
              )}
            >
              <span aria-hidden className={cn("size-2 rounded-full", COR[c].ponto)} />
              {ROTULO_CATEGORIA_EVENTO[c]}
              <span className="tabular text-muted-foreground">{contagem[c]}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="gap-0 overflow-hidden py-0">
          <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
            {DIAS_SEMANA.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {celulas.map((d, i) => {
              if (d === null) return <div key={`v${i}`} aria-hidden className="min-h-14 border-r border-b bg-muted/20 sm:min-h-28 [&:nth-child(7n)]:border-r-0" />;
              const chave = isoDia(d);
              const doDia = porDia.get(chave) ?? [];
              const fimDeSemana = i % 7 === 0 || i % 7 === 6;
              const eHoje = chave === hojeIso;
              const selecionado = chave === dia;
              const feriado = doDia.some((e) => e.categoria === "feriado");
              return (
                <button
                  key={chave}
                  type="button"
                  onClick={() => setDia(selecionado ? null : chave)}
                  aria-pressed={selecionado}
                  aria-label={`${d} de ${MESES[mes - 1]}: ${doDia.length === 0 ? "sem eventos" : `${doDia.length} ${doDia.length === 1 ? "evento" : "eventos"}`}`}
                  className={cn(
                    "flex min-h-14 flex-col items-stretch gap-1 border-r border-b p-1 text-left align-top transition-colors outline-none hover:bg-muted/60 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-28 sm:p-1.5 [&:nth-child(7n)]:border-r-0",
                    (fimDeSemana || feriado) && "bg-muted/30",
                    selecionado && "bg-accent hover:bg-accent",
                  )}
                >
                  <span
                    className={cn(
                      "tabular inline-flex size-6 items-center justify-center self-center rounded-full text-xs sm:self-start",
                      eHoje && "bg-primary font-semibold text-primary-foreground",
                      !eHoje && (fimDeSemana || feriado) && "text-muted-foreground",
                    )}
                  >
                    {d}
                  </span>
                  {/* Celular: pontos por categoria */}
                  {doDia.length > 0 && (
                    <span className="flex flex-wrap justify-center gap-0.5 sm:hidden">
                      {CATEGORIAS_EVENTO.filter((c) => doDia.some((e) => e.categoria === c)).map((c) => (
                        <span key={c} aria-hidden className={cn("size-1.5 rounded-full", COR[c].ponto)} />
                      ))}
                    </span>
                  )}
                  {/* Telas maiores: até 3 eventos + contador */}
                  <span className="hidden flex-col gap-0.5 sm:flex">
                    {doDia.slice(0, MAX_NO_DIA).map((e) => (
                      <span key={e.id} className={cn("truncate rounded px-1 py-0.5 text-[11px] leading-tight", COR[e.categoria].chip)} title={e.titulo}>
                        {e.empresa && <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ backgroundColor: e.empresa.cor }} />}
                        {e.titulo}
                      </span>
                    ))}
                    {doDia.length > MAX_NO_DIA && (
                      <span className="px-1 text-[11px] text-muted-foreground">+{doDia.length - MAX_NO_DIA} mais</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="gap-0 py-0 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-card px-4 py-3">
            <h2 className="text-sm font-medium">{dia ? `Agenda de ${rotuloDia(dia)}` : `Agenda de ${MESES[mes - 1]}`}</h2>
            {dia && (
              <Button variant="ghost" size="xs" onClick={() => setDia(null)}>
                <X /> Ver mês
              </Button>
            )}
          </div>
          {agenda.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <CalendarX2 className="size-7 text-muted-foreground" />
              <p className="text-sm font-medium">{dia ? "Nenhum evento neste dia" : eventos.length === 0 ? "Nenhum evento neste mês" : "Nenhum evento nas categorias selecionadas"}</p>
              <p className="max-w-60 text-xs text-muted-foreground">
                {eventos.length > 0 && ativas.size < CATEGORIAS_EVENTO.length ? "Reative as categorias acima para ver mais." : "Obrigações, vencimentos e feriados aparecem aqui automaticamente."}
              </p>
            </div>
          ) : (
            <ol className="divide-y">
              {diasAgenda.map((d) => (
                <li key={d} className="px-4 py-3">
                  <p className={cn("mb-2 text-xs font-medium tracking-wide uppercase", d === hojeIso ? "text-primary" : "text-muted-foreground")}>
                    {rotuloDia(d)}
                    {d === hojeIso && " · hoje"}
                  </p>
                  <ul className="space-y-2">
                    {agenda
                      .filter((e) => e.data === d)
                      .map((e) => (
                        <li key={e.id}>
                          <ItemAgenda evento={e} />
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

function ItemAgenda({ evento: e }: { evento: EventoCalendario }) {
  const conteudo = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-snug font-medium">{e.titulo}</span>
        {e.detalhe && <span className="block text-xs text-muted-foreground">{e.detalhe}</span>}
        {e.empresa && (
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: e.empresa.cor }} />
            {e.empresa.nome}
          </span>
        )}
      </span>
      {e.href && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const classe = cn("flex gap-2 rounded-md border-l-2 py-1 pr-1 pl-2.5", COR[e.categoria].barra);
  return e.href ? (
    <Link href={e.href} className={cn(classe, "hover:bg-muted")}>
      {conteudo}
    </Link>
  ) : (
    <div className={classe}>{conteudo}</div>
  );
}

function rotuloDia(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  const semana = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `${d} de ${MESES[m - 1]}, ${semana}`;
}
