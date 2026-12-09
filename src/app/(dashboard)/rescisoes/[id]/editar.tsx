"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo, aplicarErros } from "@/components/form/campo";
import { deIso, formatarData } from "@/lib/datas";
import { AVISOS, avisoAplicavel, prazoPagamentoRescisao, ROTULO_AVISO, ROTULO_TIPO_RESCISAO, TIPOS_RESCISAO } from "@/lib/rescisoes";
import { schemaAlterarRescisao, type DadosAlterarRescisao } from "@/lib/validacao/rescisoes";
import { alterarRescisao, corrigirDatasRescisao } from "../actions";

const OK = /^\d{4}-\d{2}-\d{2}$/;

// ───────────── Alterar (processo em aberto e não pago) ─────────────

export function AlterarRescisao({ atual, emExperiencia }: { atual: DadosAlterarRescisao; emExperiencia: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const form = useForm<DadosAlterarRescisao>({ resolver: zodResolver(schemaAlterarRescisao), defaultValues: atual });
  const { register, control, handleSubmit, formState, setError, setValue, reset, getValues } = form;
  const e = formState.errors;
  const [tipo, avisoPrevio, dataAviso, diasAviso, ultimoDia] = useWatch({ control, name: ["tipo", "avisoPrevio", "dataAviso", "diasAviso", "ultimoDia"] });
  const temAviso = avisoAplicavel(tipo);

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await alterarRescisao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
    }),
  );

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) reset(atual);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Pencil /> Alterar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Alterar desligamento</DialogTitle>
          <DialogDescription>Disponível enquanto o processo está em aberto e o pagamento não foi registrado. O prazo de pagamento é recalculado pelo último dia.</DialogDescription>
        </DialogHeader>
        <form id="form-alterar-rescisao" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Tipo de desligamento" erro={e.tipo?.message} className="sm:col-span-2">
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v);
                    if (!avisoAplicavel(v as DadosAlterarRescisao["tipo"])) {
                      setValue("avisoPrevio", "NAO_SE_APLICA");
                      setValue("dataAviso", "");
                      setValue("diasAviso", null);
                    } else {
                      if (getValues("avisoPrevio") === "NAO_SE_APLICA") setValue("avisoPrevio", "INDENIZADO");
                      if (!getValues("diasAviso")) setValue("diasAviso", 30);
                    }
                  }}
                >
                  <SelectTrigger className="w-full" aria-invalid={!!e.tipo}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_RESCISAO.filter((t) => t !== "TERMINO_EXPERIENCIA" || emExperiencia || atual.tipo === t).map((t) => (
                      <SelectItem key={t} value={t}>
                        {ROTULO_TIPO_RESCISAO[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          {temAviso && (
            <>
              <Campo rotulo="Aviso prévio" erro={e.avisoPrevio?.message}>
                <Controller
                  control={control}
                  name="avisoPrevio"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-invalid={!!e.avisoPrevio}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {AVISOS.filter((a) => a !== "NAO_SE_APLICA").map((a) => (
                          <SelectItem key={a} value={a}>
                            {ROTULO_AVISO[a]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Campo>
              <Campo id="ar-aviso" rotulo="Data do aviso" erro={e.dataAviso?.message}>
                <Input id="ar-aviso" type="date" aria-invalid={!!e.dataAviso} {...register("dataAviso")} />
              </Campo>
              <Campo id="ar-dias" rotulo="Dias de aviso" erro={e.diasAviso?.message} dica="30 + 3 por ano completo (Lei 12.506), até 90.">
                <Input id="ar-dias" type="number" min={30} max={90} aria-invalid={!!e.diasAviso} {...register("diasAviso", { setValueAs: (v) => (v === "" || v === null ? null : Number(v)) })} />
              </Campo>
            </>
          )}
          <Campo id="ar-ultimo" rotulo="Último dia do contrato" erro={e.ultimoDia?.message} dica={OK.test(ultimoDia) ? `Pagamento até ${formatarData(prazoPagamentoRescisao(deIso(ultimoDia)))}` : undefined}>
            <Input id="ar-ultimo" type="date" aria-invalid={!!e.ultimoDia} {...register("ultimoDia")} />
          </Campo>
          {temAviso && avisoPrevio === "TRABALHADO" && diasAviso && diasAviso > 30 && (
            <p className="text-xs text-muted-foreground sm:col-span-2">Os {diasAviso - 30} dias além dos 30 trabalhados são indenizados no cálculo.</p>
          )}
          {OK.test(dataAviso) && OK.test(ultimoDia) && ultimoDia < dataAviso && <p className="text-xs text-destructive sm:col-span-2">O último dia é anterior ao aviso.</p>}
          <Campo id="ar-obs" rotulo="Observação (opcional)" erro={e.observacao?.message} className="sm:col-span-2">
            <Textarea id="ar-obs" rows={2} {...register("observacao")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button type="submit" form="form-alterar-rescisao" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar alterações
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Corrigir datas (qualquer processo não cancelado) ─────────────

type Datas = { dataAviso: string; ultimoDia: string; pagoEm: string };

export function CorrigirDatasRescisao({
  id,
  atual,
  temAviso,
  temPagamento,
  concluida,
  hojeIso,
}: {
  id: string;
  atual: Datas;
  temAviso: boolean;
  temPagamento: boolean;
  concluida: boolean;
  hojeIso: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [datas, setDatas] = useState<Datas>(atual);
  const [motivo, setMotivo] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, iniciar] = useTransition();
  const mudar = (campo: keyof Datas) => (ev: React.ChangeEvent<HTMLInputElement>) => setDatas((d) => ({ ...d, [campo]: ev.target.value }));

  function salvar() {
    iniciar(async () => {
      setErros({});
      const r = await corrigirDatasRescisao({ id, ...datas, motivo });
      if (!r.ok) {
        setErros(Object.fromEntries(Object.entries(r.campos ?? {}).map(([k, v]) => [k, v?.[0] ?? ""])));
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
    });
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) {
          setDatas(atual);
          setMotivo("");
          setErros({});
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <CalendarClock /> Corrigir datas
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Corrigir datas do desligamento</DialogTitle>
          <DialogDescription>
            Use para corrigir datas lançadas errado. A correção e o motivo ficam registrados no histórico.
            {concluida && " Como o desligamento já foi concluído, a data de desligamento do colaborador também é corrigida."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {temAviso && (
            <Campo id="cd-aviso" rotulo="Data do aviso" erro={erros.dataAviso}>
              <Input id="cd-aviso" type="date" value={datas.dataAviso} onChange={mudar("dataAviso")} aria-invalid={!!erros.dataAviso} />
            </Campo>
          )}
          <Campo
            id="cd-ultimo"
            rotulo="Último dia do contrato"
            erro={erros.ultimoDia}
            dica={OK.test(datas.ultimoDia) ? `Prazo de pagamento: ${formatarData(prazoPagamentoRescisao(deIso(datas.ultimoDia)))}` : undefined}
          >
            <Input id="cd-ultimo" type="date" value={datas.ultimoDia} max={concluida ? hojeIso : undefined} onChange={mudar("ultimoDia")} aria-invalid={!!erros.ultimoDia} />
          </Campo>
          {temPagamento && (
            <Campo id="cd-pago" rotulo="Data do pagamento" erro={erros.pagoEm}>
              <Input id="cd-pago" type="date" value={datas.pagoEm} max={hojeIso} onChange={mudar("pagoEm")} aria-invalid={!!erros.pagoEm} />
            </Campo>
          )}
          <Campo id="cd-motivo" rotulo="Motivo da correção" erro={erros.motivo} className="sm:col-span-2">
            <Textarea id="cd-motivo" rows={2} value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Ex.: último dia lançado errado; o correto consta no TRCT." aria-invalid={!!erros.motivo} />
          </Campo>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button onClick={salvar} disabled={pendente || motivo.trim().length < 10}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar correção
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
