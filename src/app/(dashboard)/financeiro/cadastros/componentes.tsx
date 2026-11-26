"use client";

import { useState, useTransition } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus, Power } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Campo, aplicarErros } from "@/components/form/campo";
import { schemaContaBancaria, type DadosContaBancaria } from "@/lib/validacao/financeiro-extra";
import { alternarCategoria, alternarCentroCusto, alternarContaBancaria, criarCategoria, criarCentroCusto, salvarContaBancaria } from "./actions";

type Empresa = { id: string; nome: string };

function SeletorEmpresa({ empresas, valor, aoMudar, erro }: { empresas: Empresa[]; valor: string; aoMudar: (v: string) => void; erro?: string }) {
  if (empresas.length <= 1) return null;
  return (
    <Campo rotulo="Empresa" erro={erro} className="sm:col-span-2">
      <Select value={valor} onValueChange={aoMudar}>
        <SelectTrigger className="w-full" aria-invalid={!!erro}>
          <SelectValue placeholder="Selecione a empresa" />
        </SelectTrigger>
        <SelectContent>
          {empresas.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {e.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Campo>
  );
}

export function FormConta({ empresas, empresaPadrao, conta, desativado }: { empresas: Empresa[]; empresaPadrao: string | null; conta?: DadosContaBancaria & { id: string }; desativado?: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const vazio: DadosContaBancaria = { empresaId: empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""), nome: "", banco: "", agencia: "", numero: "", saldoInicial: "", dataSaldoInicial: "" };
  const form = useForm<DadosContaBancaria>({ resolver: zodResolver(schemaContaBancaria), defaultValues: conta ?? vazio });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;
  if (desativado) {
    return (
      <Button disabled title={desativado}>
        <Plus /> Nova conta
      </Button>
    );
  }
  const enviar = handleSubmit((d) =>
    iniciar(async () => {
      const r = await salvarContaBancaria(d);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!conta) reset(vazio);
    }),
  );
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        {conta ? (
          <Button size="icon-sm" variant="ghost" aria-label={`Editar ${conta.nome}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus /> Nova conta
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{conta ? "Editar conta bancária" : "Nova conta bancária"}</DialogTitle>
          <DialogDescription>Usada nos lançamentos, no fluxo de caixa e na conciliação dos extratos.</DialogDescription>
        </DialogHeader>
        <form id="form-conta" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          {!conta && <Controller control={control} name="empresaId" render={({ field }) => <SeletorEmpresa empresas={empresas} valor={field.value} aoMudar={field.onChange} erro={e.empresaId?.message} />} />}
          <Campo id="c-nome" rotulo="Nome da conta" erro={e.nome?.message} dica="Ex.: Itaú movimento">
            <Input id="c-nome" aria-invalid={!!e.nome} {...register("nome")} />
          </Campo>
          <Campo id="c-banco" rotulo="Banco" erro={e.banco?.message}>
            <Input id="c-banco" aria-invalid={!!e.banco} {...register("banco")} />
          </Campo>
          <Campo id="c-ag" rotulo="Agência (opcional)" erro={e.agencia?.message}>
            <Input id="c-ag" {...register("agencia")} />
          </Campo>
          <Campo id="c-num" rotulo="Conta (opcional)" erro={e.numero?.message}>
            <Input id="c-num" {...register("numero")} />
          </Campo>
          <Campo id="c-saldo" rotulo="Saldo inicial (R$)" erro={e.saldoInicial?.message} dica="Use − para saldo negativo.">
            <Input id="c-saldo" inputMode="decimal" placeholder="0,00" {...register("saldoInicial")} />
          </Campo>
          <Campo id="c-data" rotulo="Data do saldo inicial" erro={e.dataSaldoInicial?.message}>
            <Input id="c-data" type="date" {...register("dataSaldoInicial")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-conta" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Alternar({ id, ativo, rotulo, alvo }: { id: string; ativo: boolean; rotulo: string; alvo: "conta" | "centro" | "categoria" }) {
  const [pendente, iniciar] = useTransition();
  const acao = alvo === "conta" ? alternarContaBancaria : alvo === "centro" ? alternarCentroCusto : alternarCategoria;
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pendente}
      aria-label={`${ativo ? "Desativar" : "Reativar"} ${rotulo}`}
      onClick={() =>
        iniciar(async () => {
          const r = await acao({ id, ativo: !ativo });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <Power />} {ativo ? "Desativar" : "Reativar"}
    </Button>
  );
}

export function NovoItem({ empresas, empresaPadrao, alvo, desativado }: { empresas: Empresa[]; empresaPadrao: string | null; alvo: "centro" | "categoria"; desativado?: string }) {
  const [empresaId, setEmpresaId] = useState(empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""));
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<"RECEITA" | "DESPESA">("DESPESA");
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-2 border-b px-4 py-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        iniciar(async () => {
          const r = alvo === "centro" ? await criarCentroCusto({ empresaId, nome }) : await criarCategoria({ empresaId, nome, tipo });
          if (!r.ok) {
            toast.error(r.campos ? Object.values(r.campos)[0]?.[0] ?? r.erro : r.erro);
            return;
          }
          toast.success(r.mensagem);
          setNome("");
        });
      }}
    >
      {empresas.length > 1 && (
        <Select value={empresaId} onValueChange={setEmpresaId}>
          <SelectTrigger className="w-44" aria-label="Empresa">
            <SelectValue placeholder="Empresa" />
          </SelectTrigger>
          <SelectContent>
            {empresas.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {alvo === "categoria" && (
        <Select value={tipo} onValueChange={(v) => setTipo(v as "RECEITA" | "DESPESA")}>
          <SelectTrigger className="w-32" aria-label="Tipo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="DESPESA">Despesa</SelectItem>
            <SelectItem value="RECEITA">Receita</SelectItem>
          </SelectContent>
        </Select>
      )}
      <Input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder={alvo === "centro" ? "Novo centro de custo" : "Nova categoria"} aria-label="Nome" className="w-56 flex-1" disabled={!!desativado} />
      <Button type="submit" variant="outline" disabled={pendente || nome.trim().length < 2 || !empresaId || !!desativado} title={desativado}>
        {pendente ? <Loader2 className="animate-spin" /> : <Plus />} Incluir
      </Button>
    </form>
  );
}
