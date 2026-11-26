"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { cn } from "@/lib/utils";
import { categoriasDisponiveis, ROTULO_TIPO_LANCAMENTO, TIPOS_LANCAMENTO } from "@/lib/financeiro";
import { schemaLancamento, type DadosLancamento } from "@/lib/validacao/financeiro";
import { salvarLancamento } from "./actions";

export type EmpresaOpcao = { id: string; nome: string };

/** Cadastros da estrutura completa (null enquanto a migration de conciliação/notas não existir). */
export type ExtrasFinanceiro = {
  contas: { id: string; nome: string; empresaId: string; ativa: boolean }[];
  centros: { id: string; nome: string; empresaId: string; ativo: boolean }[];
  categorias: { tipo: "RECEITA" | "DESPESA"; nome: string; empresaId: string; ativa: boolean }[];
} | null;

type Props = {
  empresas: EmpresaOpcao[];
  empresaPadrao: string | null;
  hojeIso: string;
  /** Edição: valores atuais. O diálogo é controlado por quem abre. */
  lancamento?: DadosLancamento;
  aberto?: boolean;
  aoMudarAberto?: (aberto: boolean) => void;
  extras?: ExtrasFinanceiro;
};

export function FormLancamento({ empresas, empresaPadrao, hojeIso, lancamento, aberto, aoMudarAberto, extras = null }: Props) {
  const [abertoInterno, setAbertoInterno] = useState(false);
  const controlado = aberto !== undefined;
  const estaAberto = controlado ? aberto : abertoInterno;
  const setAberto = (v: boolean) => (controlado ? aoMudarAberto?.(v) : setAbertoInterno(v));
  const [pendente, iniciar] = useTransition();
  const edicao = !!lancamento;

  const vazio: DadosLancamento = {
    empresaId: empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""),
    tipo: "RECEITA",
    descricao: "",
    categoria: "",
    valor: "",
    vencimento: hojeIso,
    pago: false,
    pagamento: "",
    observacao: "",
    competencia: "",
    contaBancariaId: "",
    centroCustoId: "",
  };

  const form = useForm<DadosLancamento>({ resolver: zodResolver(schemaLancamento), defaultValues: lancamento ?? vazio });
  const { register, control, handleSubmit, formState, setError, reset, setValue } = form;
  const e = formState.errors;
  const [tipo, pago, empresaId] = useWatch({ control, name: ["tipo", "pago", "empresaId"] });
  const categorias = categoriasDisponiveis(tipo, (extras?.categorias ?? []).filter((c) => c.empresaId === empresaId));
  const contas = (extras?.contas ?? []).filter((c) => c.empresaId === empresaId && (c.ativa || c.id === lancamento?.contaBancariaId));
  const centros = (extras?.centros ?? []).filter((c) => c.empresaId === empresaId && (c.ativo || c.id === lancamento?.centroCustoId));

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarLancamento(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!edicao) reset(vazio);
    }),
  );

  return (
    <Dialog open={estaAberto} onOpenChange={setAberto}>
      {!controlado && (
        <DialogTrigger asChild>
          <Button>
            <Plus /> Novo lançamento
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar lançamento" : "Novo lançamento"}</DialogTitle>
          <DialogDescription>Contas a receber (receitas) e a pagar (despesas). Os totais seguem a data de referência escolhida na tela.</DialogDescription>
        </DialogHeader>

        <form id="form-lancamento" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Controller
            control={control}
            name="tipo"
            render={({ field }) => (
              <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:col-span-2">
                {TIPOS_LANCAMENTO.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={field.value === t}
                    onClick={() => {
                      if (field.value === t) return;
                      field.onChange(t);
                      setValue("categoria", "");
                    }}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      field.value === t ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {ROTULO_TIPO_LANCAMENTO[t]}
                  </button>
                ))}
              </div>
            )}
          />

          {empresas.length > 1 && (
            <Campo rotulo="Empresa" erro={e.empresaId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="empresaId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      setValue("contaBancariaId", "");
                      setValue("centroCustoId", "");
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!e.empresaId}>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {empresas.map((emp) => (
                        <SelectItem key={emp.id} value={emp.id}>
                          {emp.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          )}

          <Campo id="descricao" rotulo="Descrição" erro={e.descricao?.message} className="sm:col-span-2">
            <Input id="descricao" aria-invalid={!!e.descricao} {...register("descricao")} />
          </Campo>

          <Campo rotulo="Categoria" erro={e.categoria?.message}>
            <Controller
              control={control}
              name="categoria"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full" aria-invalid={!!e.categoria}>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {categorias.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>

          <Campo id="valor" rotulo="Valor (R$)" erro={e.valor?.message}>
            <Input id="valor" inputMode="decimal" placeholder="0,00" aria-invalid={!!e.valor} {...register("valor")} />
          </Campo>

          <Campo id="vencimento" rotulo="Vencimento" erro={e.vencimento?.message}>
            <Input id="vencimento" type="date" aria-invalid={!!e.vencimento} {...register("vencimento")} />
          </Campo>

          <Controller
            control={control}
            name="pago"
            render={({ field }) => (
              <label className="flex items-center justify-between gap-3 self-end rounded-md border px-3 py-1.5 text-sm">
                {tipo === "RECEITA" ? "Já recebido" : "Já pago"}
                <Switch
                  checked={field.value}
                  onCheckedChange={(v) => {
                    field.onChange(v);
                    if (v && !form.getValues("pagamento")) setValue("pagamento", hojeIso);
                    if (!v) setValue("pagamento", "");
                  }}
                />
              </label>
            )}
          />

          {pago && (
            <Campo id="pagamento" rotulo={tipo === "RECEITA" ? "Data do recebimento" : "Data do pagamento"} erro={e.pagamento?.message}>
              <Input id="pagamento" type="date" aria-invalid={!!e.pagamento} {...register("pagamento")} />
            </Campo>
          )}

          {extras && (
            <>
              <Campo id="competencia" rotulo="Competência (opcional)" erro={e.competencia?.message}>
                <Input id="competencia" type="month" {...register("competencia")} />
              </Campo>
              <Campo rotulo="Conta bancária (opcional)" erro={e.contaBancariaId?.message}>
                <Controller
                  control={control}
                  name="contaBancariaId"
                  render={({ field }) => (
                    <Select value={field.value || "__nenhuma"} onValueChange={(v) => field.onChange(v === "__nenhuma" ? "" : v)}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__nenhuma">Sem conta definida</SelectItem>
                        {contas.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Campo>
              {centros.length > 0 && (
                <Campo rotulo="Centro de custo (opcional)" erro={e.centroCustoId?.message} className="sm:col-span-2">
                  <Controller
                    control={control}
                    name="centroCustoId"
                    render={({ field }) => (
                      <Select value={field.value || "__nenhum"} onValueChange={(v) => field.onChange(v === "__nenhum" ? "" : v)}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__nenhum">Sem centro de custo</SelectItem>
                          {centros.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Campo>
              )}
            </>
          )}

          <Campo id="observacao" rotulo="Observação (opcional)" erro={e.observacao?.message} className="sm:col-span-2">
            <textarea
              id="observacao"
              rows={2}
              className="min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
              {...register("observacao")}
            />
          </Campo>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-lancamento" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
