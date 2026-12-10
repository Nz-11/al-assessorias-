"use client";

import { useState, useTransition } from "react";
import { Ban, FileSignature, Loader2, PenLine, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { TEXTO_ACEITE } from "@/lib/assinaturas";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { assinarDocumento, cancelarPedidoAssinatura, opcoesAssinatura, pedirAssinatura, recusarAssinatura } from "./actions";

// ───────────── Signatário ─────────────

export function AssinarDocumento({ id, documento, linkArquivo }: { id: string; documento: string; linkArquivo: string | null }) {
  const [aberto, setAberto] = useState(false);
  const [concordo, setConcordo] = useState(false);
  const [abriu, setAbriu] = useState(false);
  const [senha, setSenha] = useState("");
  const [erroSenha, setErroSenha] = useState("");
  const [pendente, iniciar] = useTransition();

  function assinar() {
    iniciar(async () => {
      setErroSenha("");
      const r = await assinarDocumento({ id, concordo: concordo as true, senha });
      if (!r.ok) {
        setSenha("");
        if (r.campos?.senha) setErroSenha(r.campos.senha[0]);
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
        setConcordo(false);
        setSenha("");
        setErroSenha("");
        setAbriu(false);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <PenLine /> Assinar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assinar “{documento}”</DialogTitle>
          <DialogDescription>Leia o documento antes de assinar. A assinatura registra data, hora, IP, navegador e a impressão digital (SHA-256) do arquivo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {linkArquivo ? (
            <Button variant="outline" asChild>
              <a href={linkArquivo} target="_blank" rel="noopener" onClick={() => setAbriu(true)}>
                <FileSignature /> Abrir o documento
              </a>
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">O arquivo está indisponível no momento. Tente mais tarde.</p>
          )}
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={concordo} onCheckedChange={(v) => setConcordo(v === true)} className="mt-0.5" />
            <span>{TEXTO_ACEITE}</span>
          </label>
          <Campo id="assinar-senha" rotulo="Sua senha de acesso" erro={erroSenha}>
            <Input
              id="assinar-senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && concordo && senha && !pendente) assinar();
              }}
              aria-invalid={!!erroSenha}
            />
          </Campo>
          {!abriu && linkArquivo && <p className="text-xs text-muted-foreground">Dica: abra o documento acima antes de assinar.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)} disabled={pendente}>
            Voltar
          </Button>
          <Button onClick={assinar} disabled={!concordo || !senha || !linkArquivo || pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Assinar documento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RecusarAssinatura({ id, documento }: { id: string; documento: string }) {
  return (
    <DialogoConfirmacao
      gatilho={
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
          <X /> Recusar
        </Button>
      }
      titulo={`Recusar a assinatura de “${documento}”?`}
      descricao="A equipe da AL Assessorias verá a recusa e o motivo."
      rotuloConfirmar="Recusar"
      destrutivo
      motivo={{ rotulo: "Motivo da recusa" }}
      executar={(motivo) => recusarAssinatura({ id, motivo })}
    />
  );
}

// ───────────── Equipe ─────────────

export function CancelarPedido({ id, rotulo }: { id: string; rotulo: string }) {
  return (
    <DialogoConfirmacao
      gatilho={
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
          <Ban /> Cancelar
        </Button>
      }
      titulo="Cancelar pedido de assinatura?"
      descricao={rotulo}
      rotuloConfirmar="Cancelar pedido"
      destrutivo
      motivo={{ rotulo: "Motivo do cancelamento" }}
      executar={(motivo) => cancelarPedidoAssinatura({ id, motivo })}
    />
  );
}

type Opcao = { id: string; nome: string; email: string; perfil: "CLIENTE" | "COLABORADOR"; jaPendente: boolean };

export function PedirAssinatura({ documentoId, documento, hojeIso }: { documentoId: string; documento: string; hojeIso: string }) {
  const [aberto, setAberto] = useState(false);
  const [opcoes, setOpcoes] = useState<Opcao[] | null>(null);
  const [erroOpcoes, setErroOpcoes] = useState("");
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [prazo, setPrazo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [carregando, iniciarCarga] = useTransition();
  const [pendente, iniciar] = useTransition();

  function abrir(v: boolean) {
    setAberto(v);
    setOpcoes(null);
    setErroOpcoes("");
    setEscolhidos([]);
    setPrazo("");
    setMensagem("");
    if (v) {
      iniciarCarga(async () => {
        const r = await opcoesAssinatura({ documentoId });
        if (r.ok) setOpcoes(r.dados!.opcoes);
        else setErroOpcoes(r.erro);
      });
    }
  }

  function enviar() {
    iniciar(async () => {
      const r = await pedirAssinatura({ documentoId, signatarioIds: escolhidos, prazo, mensagem });
      if (!r.ok) {
        toast.error(r.campos?.prazo?.[0] ?? r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
    });
  }

  return (
    <Dialog open={aberto} onOpenChange={abrir}>
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={`Pedir assinatura de ${documento}`} title="Pedir assinatura">
          <FileSignature />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pedir assinatura</DialogTitle>
          <DialogDescription>
            “{documento}”. Quem tem login (cliente da empresa ou o próprio colaborador) assina em Assinaturas, com “Li e concordo” e a senha.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {carregando && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Carregando…
            </p>
          )}
          {erroOpcoes && <p className="text-sm text-destructive">{erroOpcoes}</p>}
          {opcoes && opcoes.length === 0 && (
            <p className="text-sm text-muted-foreground">Ninguém com login pode assinar este documento. Cadastre um usuário Cliente da empresa ou um usuário Colaborador para o dono do documento.</p>
          )}
          {opcoes && opcoes.length > 0 && (
            <div className="grid gap-2 rounded-md border p-3">
              {opcoes.map((o) => (
                <label key={o.id} className="flex items-center gap-2.5 text-sm">
                  <Checkbox
                    disabled={o.jaPendente}
                    checked={escolhidos.includes(o.id)}
                    onCheckedChange={(v) => setEscolhidos((l) => (v ? [...l, o.id] : l.filter((x) => x !== o.id)))}
                  />
                  <span className="min-w-0">
                    {o.nome} <span className="text-muted-foreground">· {ROTULO_PERFIL[o.perfil]}</span>
                    <span className="block truncate text-xs text-muted-foreground">{o.jaPendente ? "Já tem pedido pendente" : o.email}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <Campo id="assin-prazo" rotulo="Prazo (opcional)">
            <Input id="assin-prazo" type="date" min={hojeIso} value={prazo} onChange={(e) => setPrazo(e.target.value)} />
          </Campo>
          <Campo id="assin-msg" rotulo="Mensagem (opcional)">
            <Textarea id="assin-msg" rows={2} value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
          </Campo>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button onClick={enviar} disabled={escolhidos.length === 0 || pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Enviar pedido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BotaoImprimir() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Imprimir comprovante
    </Button>
  );
}
