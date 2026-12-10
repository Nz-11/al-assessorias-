"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { PERFIS, schemaUsuario, type DadosUsuario } from "@/lib/validacao/usuario";
import { salvarUsuario } from "./actions";

type Empresa = { id: string; nomeFantasia: string };
type OpcaoColaborador = { id: string; nome: string; email: string; empresa: string };

function Erro({ msg }: { msg?: string }) {
  return msg ? <p className="text-xs text-destructive">{msg}</p> : null;
}

export function FormUsuario({
  usuario,
  empresas,
  colaboradores,
  ocupados,
}: {
  usuario?: Omit<DadosUsuario, "senha">;
  empresas: Empresa[];
  colaboradores: OpcaoColaborador[];
  /** Colaboradores que já têm login (fora deste usuário). */
  ocupados: { usuarioId: string; colaboradorId: string }[];
}) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!usuario;

  const form = useForm<DadosUsuario>({
    resolver: zodResolver(schemaUsuario),
    defaultValues: usuario
      ? { ...usuario, senha: "" }
      : { nome: "", email: "", perfil: "ANALISTA", empresaIds: [], colaboradorId: "", ativo: true, senha: "" },
  });
  const { register, control, handleSubmit, formState, setError, reset, getValues, setValue } = form;
  const perfil = useWatch({ control, name: "perfil" });
  const livres = colaboradores.filter((c) => !ocupados.some((o) => o.colaboradorId === c.id && o.usuarioId !== usuario?.id));

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarUsuario(dados);
      if (!r.ok) {
        for (const [campo, msgs] of Object.entries(r.campos ?? {})) {
          setError(campo as keyof DadosUsuario, { message: msgs[0] });
        }
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!edicao) reset();
    }),
  );

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        {edicao ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${usuario.nome}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus /> Novo usuário
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar usuário" : "Novo usuário"}</DialogTitle>
          <DialogDescription>Analistas e clientes só enxergam as empresas vinculadas. Colaboradores veem apenas os próprios dados.</DialogDescription>
        </DialogHeader>

        <form id="form-usuario" onSubmit={enviar} noValidate className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="nome">Nome</Label>
            <Input id="nome" aria-invalid={!!formState.errors.nome} {...register("nome")} />
            <Erro msg={formState.errors.nome?.message} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" aria-invalid={!!formState.errors.email} {...register("email")} />
            <Erro msg={formState.errors.email?.message} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Perfil</Label>
              <Controller
                control={control}
                name="perfil"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PERFIS.map((p) => (
                        <SelectItem key={p} value={p}>
                          {ROTULO_PERFIL[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="senha">{edicao ? "Nova senha" : "Senha"}</Label>
              <Input
                id="senha"
                type="password"
                autoComplete="new-password"
                placeholder={edicao ? "Manter a atual" : "Mínimo 8 caracteres"}
                aria-invalid={!!formState.errors.senha}
                {...register("senha")}
              />
              <Erro msg={formState.errors.senha?.message} />
            </div>
          </div>

          {perfil === "COLABORADOR" && (
            <div className="grid gap-1.5">
              <Label>Colaborador</Label>
              <Controller
                control={control}
                name="colaboradorId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      // Sugere nome e e-mail do cadastro quando ainda estão vazios.
                      const c = colaboradores.find((x) => x.id === v);
                      if (c && !getValues("nome").trim()) setValue("nome", c.nome);
                      if (c?.email && !getValues("email").trim()) setValue("email", c.email);
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!formState.errors.colaboradorId}>
                      <SelectValue placeholder="Selecione o colaborador" />
                    </SelectTrigger>
                    <SelectContent>
                      {livres.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">Nenhum colaborador disponível.</p>}
                      {livres.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nome}
                          <span className="text-muted-foreground"> · {c.empresa}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <Erro msg={formState.errors.colaboradorId?.message} />
              <p className="text-xs text-muted-foreground">Ele verá só o próprio cadastro, férias, afastamentos e as solicitações que abrir. Desligados não entram.</p>
            </div>
          )}

          {(perfil === "ANALISTA" || perfil === "CLIENTE") && (
            <div className="grid gap-2">
              <Label>Empresas vinculadas</Label>
              <Controller
                control={control}
                name="empresaIds"
                render={({ field }) => (
                  <div className="grid max-h-44 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
                    {empresas.length === 0 && (
                      <p className="text-sm text-muted-foreground">Nenhuma empresa cadastrada.</p>
                    )}
                    {empresas.map((e) => (
                      <label key={e.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={field.value.includes(e.id)}
                          onCheckedChange={(v) =>
                            field.onChange(v ? [...field.value, e.id] : field.value.filter((x) => x !== e.id))
                          }
                        />
                        {e.nomeFantasia}
                      </label>
                    ))}
                  </div>
                )}
              />
              <Erro msg={formState.errors.empresaIds?.message} />
            </div>
          )}

          <Controller
            control={control}
            name="ativo"
            render={({ field }) => (
              <label className="flex items-center justify-between rounded-md border px-3 py-2.5 text-sm">
                <span>
                  <span className="block font-medium">Acesso ativo</span>
                  <span className="text-xs text-muted-foreground">Usuários inativos não conseguem entrar.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-usuario" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
