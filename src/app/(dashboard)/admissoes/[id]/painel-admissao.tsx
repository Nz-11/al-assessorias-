"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Ban, CheckCircle2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { deIso, fimExperiencia, formatarData } from "@/lib/datas";
import { schemaConcluirAdmissao, type DadosConcluirAdmissao } from "@/lib/validacao/admissoes";
import { avancarEtapaAdmissao, cancelarAdmissao, concluirAdmissao, incluirItemChecklist, marcarItemChecklist } from "../actions";

type Item = { id: string; descricao: string; feito: boolean; feitoInfo?: string };

/** Lista de itens de uma etapa com marcação otimista. */
export function ChecklistEtapa({ itens, editavel }: { itens: Item[]; editavel: boolean }) {
  const [otimista, aplicar] = useOptimistic(itens, (atual, m: { id: string; feito: boolean }) =>
    atual.map((i) => (i.id === m.id ? { ...i, feito: m.feito } : i)),
  );
  const [, iniciar] = useTransition();

  function alternar(id: string, feito: boolean) {
    iniciar(async () => {
      aplicar({ id, feito });
      const r = await marcarItemChecklist({ id, feito });
      if (!r.ok) toast.error(r.erro);
    });
  }

  return (
    <ul className="space-y-2">
      {otimista.map((i) => (
        <li key={i.id} className="flex items-start gap-2.5">
          <Checkbox id={`item-${i.id}`} checked={i.feito} disabled={!editavel} onCheckedChange={(v) => alternar(i.id, v === true)} className="mt-0.5" />
          <label htmlFor={`item-${i.id}`} className="grid gap-0.5 text-sm leading-snug">
            <span className={i.feito ? "text-muted-foreground line-through" : undefined}>{i.descricao}</span>
            {i.feito && i.feitoInfo && <span className="text-xs text-muted-foreground">{i.feitoInfo}</span>}
          </label>
        </li>
      ))}
    </ul>
  );
}

export function IncluirItem({ admissaoId }: { admissaoId: string }) {
  const [texto, setTexto] = useState("");
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        iniciar(async () => {
          const r = await incluirItemChecklist({ admissaoId, descricao: texto });
          if (!r.ok) {
            toast.error(r.campos?.descricao?.[0] ?? r.erro);
            return;
          }
          toast.success(r.mensagem);
          setTexto("");
        });
      }}
    >
      <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Incluir item nesta etapa" aria-label="Novo item do checklist" maxLength={160} />
      <Button type="submit" variant="outline" disabled={pendente || texto.trim().length < 3}>
        {pendente ? <Loader2 className="animate-spin" /> : <Plus />} Incluir
      </Button>
    </form>
  );
}

export function AvancarEtapa({ id, rotuloProxima, pendentes }: { id: string; rotuloProxima: string; pendentes: number }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      disabled={pendente || pendentes > 0}
      title={pendentes > 0 ? `Conclua os ${pendentes} itens pendentes desta etapa` : undefined}
      onClick={() =>
        iniciar(async () => {
          const r = await avancarEtapaAdmissao({ id });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <ArrowRight />} Avançar para {rotuloProxima}
    </Button>
  );
}

export function CancelarAdmissao({ id, nome }: { id: string; nome: string }) {
  return (
    <DialogoConfirmacao
      gatilho={
        <Button variant="outline">
          <Ban /> Cancelar admissão
        </Button>
      }
      titulo="Cancelar admissão?"
      descricao={`O processo de ${nome} é encerrado sem cadastrar o colaborador. O registro fica no histórico.`}
      rotuloConfirmar="Cancelar admissão"
      destrutivo
      motivo={{ rotulo: "Motivo do cancelamento" }}
      executar={(motivo) => cancelarAdmissao({ id, motivo })}
    />
  );
}

export function ConcluirAdmissao({
  id,
  nome,
  dataPrevista,
  jornadaSemanalHoras,
  pendentes,
  empresaParam,
}: {
  id: string;
  nome: string;
  dataPrevista: string;
  jornadaSemanalHoras: string;
  pendentes: number;
  empresaParam: string | null;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const form = useForm<DadosConcluirAdmissao>({
    resolver: zodResolver(schemaConcluirAdmissao),
    defaultValues: { id, dataAdmissao: dataPrevista, matricula: "", jornadaSemanalHoras, emExperiencia: true, diasExperiencia1: 45, diasExperiencia2: 45 },
  });
  const { register, control, handleSubmit, formState, setError } = form;
  const e = formState.errors;
  const [admissao, d1, d2, emExperiencia] = useWatch({ control, name: ["dataAdmissao", "diasExperiencia1", "diasExperiencia2", "emExperiencia"] });
  const prazos = /^\d{4}-\d{2}-\d{2}$/.test(admissao) && d1 > 0 && d2 >= 0 && d1 + d2 <= 90 ? fimExperiencia(deIso(admissao), d1, d2) : null;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await concluirAdmissao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      const q = empresaParam ? `?empresa=${encodeURIComponent(empresaParam)}` : "";
      router.push(`/colaboradores/${r.dados!.colaboradorId}${q}`);
    }),
  );

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button disabled={pendentes > 0} title={pendentes > 0 ? `Ainda há ${pendentes} itens pendentes` : undefined}>
          <CheckCircle2 /> Concluir admissão
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Concluir admissão</DialogTitle>
          <DialogDescription>{nome} será cadastrado(a) como colaborador(a). Os demais dados pessoais podem ser completados depois no cadastro.</DialogDescription>
        </DialogHeader>
        <form id="form-concluir" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo id="c-data" rotulo="Data de admissão" erro={e.dataAdmissao?.message}>
            <Input id="c-data" type="date" aria-invalid={!!e.dataAdmissao} {...register("dataAdmissao")} />
          </Campo>
          <Campo id="c-mat" rotulo="Matrícula" erro={e.matricula?.message} dica="Em branco = próxima automática.">
            <Input id="c-mat" {...register("matricula")} />
          </Campo>
          <Campo id="c-horas" rotulo="Horas por semana" erro={e.jornadaSemanalHoras?.message}>
            <Input id="c-horas" inputMode="decimal" {...register("jornadaSemanalHoras")} />
          </Campo>
          <Campo rotulo="Contrato de experiência">
            <Controller
              control={control}
              name="emExperiencia"
              render={({ field }) => (
                <label className="flex h-8 items-center gap-2 text-sm">
                  <Switch checked={field.value} onCheckedChange={field.onChange} /> {field.value ? "Sim" : "Não (prazo indeterminado)"}
                </label>
              )}
            />
          </Campo>
          {emExperiencia && (
            <>
              <Campo id="c-d1" rotulo="1º período (dias)" erro={e.diasExperiencia1?.message}>
                <Input id="c-d1" type="number" min={1} max={90} {...register("diasExperiencia1", { valueAsNumber: true })} />
              </Campo>
              <Campo id="c-d2" rotulo="Prorrogação (dias)" erro={e.diasExperiencia2?.message}>
                <Input id="c-d2" type="number" min={0} max={89} {...register("diasExperiencia2", { valueAsNumber: true })} />
              </Campo>
              {prazos && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  1º período até {formatarData(prazos.fim1)}
                  {prazos.fim2 && ` · prorrogação até ${formatarData(prazos.fim2)}`}
                </p>
              )}
            </>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button type="submit" form="form-concluir" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Concluir e cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
