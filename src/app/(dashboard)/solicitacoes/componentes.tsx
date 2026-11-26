"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, MessageSquarePlus, Send } from "lucide-react";
import { toast } from "sonner";
import type { StatusSolicitacao } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Campo, aplicarErros } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { PRIORIDADES, ROTULO_PRIORIDADE, ROTULO_TRANSICAO, TIPOS_SOLICITACAO, TRANSICOES_EQUIPE } from "@/lib/solicitacoes";
import { schemaSolicitacao, type DadosSolicitacao } from "@/lib/validacao/solicitacoes";
import { alterarStatusSolicitacao, comentarSolicitacao, criarSolicitacao, definirResponsavel } from "./actions";

export function NovaSolicitacao({ empresas, empresaPadrao, empresaParam }: { empresas: { id: string; nome: string }[]; empresaPadrao: string | null; empresaParam: string | null }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const vazio: DadosSolicitacao = { empresaId: empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""), tipo: "Outros", titulo: "", descricao: "", prioridade: "MEDIA" };
  const form = useForm<DadosSolicitacao>({ resolver: zodResolver(schemaSolicitacao), defaultValues: vazio });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;
  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await criarSolicitacao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      reset(vazio);
      const q = empresaParam ? `?empresa=${encodeURIComponent(empresaParam)}` : "";
      router.push(`/solicitacoes/${r.dados!.id}${q}`);
    }),
  );
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button>
          <MessageSquarePlus /> Nova solicitação
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova solicitação</DialogTitle>
          <DialogDescription>O pedido fica registrado com data, solicitante e histórico de atendimento.</DialogDescription>
        </DialogHeader>
        <form id="form-solicitacao" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          {empresas.length > 1 && (
            <Campo rotulo="Empresa" erro={e.empresaId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="empresaId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full" aria-invalid={!!e.empresaId}>
                      <SelectValue placeholder="Selecione a empresa" />
                    </SelectTrigger>
                    <SelectContent>
                      {empresas.map((x) => (
                        <SelectItem key={x.id} value={x.id}>
                          {x.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          )}
          <Campo rotulo="Tipo" erro={e.tipo?.message}>
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_SOLICITACAO.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo rotulo="Prioridade" erro={e.prioridade?.message}>
            <Controller
              control={control}
              name="prioridade"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORIDADES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {ROTULO_PRIORIDADE[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="s-titulo" rotulo="Assunto" erro={e.titulo?.message} className="sm:col-span-2">
            <Input id="s-titulo" maxLength={120} aria-invalid={!!e.titulo} {...register("titulo")} />
          </Campo>
          <Campo id="s-desc" rotulo="Descrição" erro={e.descricao?.message} className="sm:col-span-2">
            <Textarea id="s-desc" rows={5} maxLength={4000} aria-invalid={!!e.descricao} {...register("descricao")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-solicitacao" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FormComentario({ solicitacaoId, equipe, dica }: { solicitacaoId: string; equipe: boolean; dica?: string }) {
  const [texto, setTexto] = useState("");
  const [interno, setInterno] = useState(false);
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="grid gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        iniciar(async () => {
          const r = await comentarSolicitacao({ solicitacaoId, texto, interno });
          if (!r.ok) {
            toast.error(r.campos?.texto?.[0] ?? r.erro);
            return;
          }
          toast.success(r.mensagem);
          setTexto("");
          setInterno(false);
        });
      }}
    >
      <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={4000} placeholder={dica ?? "Escreva uma mensagem"} aria-label="Mensagem" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {equipe ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={interno} onCheckedChange={setInterno} /> Nota interna (o cliente não vê)
          </label>
        ) : (
          <span />
        )}
        <Button type="submit" size="sm" disabled={pendente || texto.trim().length < 2}>
          {pendente ? <Loader2 className="animate-spin" /> : <Send />} Enviar
        </Button>
      </div>
    </form>
  );
}

export function AcoesStatus({ id, status }: { id: string; status: StatusSolicitacao }) {
  const [pendente, iniciar] = useTransition();
  const opcoes = TRANSICOES_EQUIPE[status];
  if (opcoes.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {opcoes.map((alvo) => {
        const rotulo = status === "CONCLUIDA" && alvo === "EM_ANDAMENTO" ? "Reabrir" : status === "AGUARDANDO_CLIENTE" && alvo === "EM_ANDAMENTO" ? "Retomar" : ROTULO_TRANSICAO[alvo]!;
        const precisaMotivo = alvo === "REJEITADA" || alvo === "AGUARDANDO_CLIENTE";
        if (precisaMotivo) {
          return (
            <DialogoConfirmacao
              key={alvo}
              gatilho={<Button variant={alvo === "REJEITADA" ? "outline" : "outline"}>{rotulo}</Button>}
              titulo={alvo === "REJEITADA" ? "Rejeitar solicitação?" : "Pedir informação ao cliente"}
              descricao={alvo === "REJEITADA" ? "O cliente verá o motivo. A solicitação não poderá ser reaberta." : "O cliente verá a mensagem e a solicitação volta para a equipe quando ele responder."}
              rotuloConfirmar={rotulo}
              destrutivo={alvo === "REJEITADA"}
              motivo={{ rotulo: alvo === "REJEITADA" ? "Motivo da rejeição" : "O que falta?" }}
              executar={(motivo) => alterarStatusSolicitacao({ id, status: alvo as "REJEITADA" | "AGUARDANDO_CLIENTE", motivo })}
            />
          );
        }
        return (
          <Button
            key={alvo}
            variant={alvo === "CONCLUIDA" || (status === "NOVA" && alvo === "EM_ANDAMENTO") ? "default" : "outline"}
            disabled={pendente}
            onClick={() =>
              iniciar(async () => {
                const r = await alterarStatusSolicitacao({ id, status: alvo as "EM_ANDAMENTO" | "CONCLUIDA", motivo: "" });
                if (r.ok) toast.success(r.mensagem);
                else toast.error(r.erro);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            {rotulo}
          </Button>
        );
      })}
    </div>
  );
}

export function SeletorResponsavel({ id, atual, opcoes }: { id: string; atual: string; opcoes: { id: string; nome: string }[] }) {
  const [pendente, iniciar] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Select
        value={atual || "__nenhum"}
        onValueChange={(v) =>
          iniciar(async () => {
            const r = await definirResponsavel({ id, responsavelId: v === "__nenhum" ? "" : v });
            if (r.ok) toast.success(r.mensagem);
            else toast.error(r.erro);
          })
        }
      >
        <SelectTrigger className="w-full" aria-label="Responsável">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__nenhum">Sem responsável</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pendente && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
    </span>
  );
}
