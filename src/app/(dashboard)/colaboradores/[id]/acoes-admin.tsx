"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Ban, Loader2, Trash2 } from "lucide-react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/form/campo";
import { comEmpresa } from "@/lib/empresa-param";
import type { PreviaExclusao, PreviaTransferencia } from "@/lib/colaborador-operacoes";
import { excluirColaborador, trocarEmpresaColaborador, verificarExclusaoColaborador, verificarTrocaEmpresa } from "../actions";

type Empresa = { id: string; nomeFantasia: string; corAba: string };

function ListaBloqueios({ titulo, itens }: { titulo: string; itens: { codigo: string; mensagem: string }[] }) {
  return (
    <div role="alert" className="rounded-lg border border-critico/30 bg-critico-bg px-4 py-3 text-sm text-critico">
      <p className="flex items-center gap-1.5 font-medium">
        <Ban className="size-4" /> {titulo}
      </p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
        {itens.map((b) => (
          <li key={b.codigo}>{b.mensagem}</li>
        ))}
      </ul>
    </div>
  );
}

function Verificando() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Verificando dependências…
    </p>
  );
}

// ───────────── Trocar empresa ─────────────

export function TrocarEmpresa({ colaboradorId, nome, empresas }: { colaboradorId: string; nome: string; empresas: Empresa[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [previa, setPrevia] = useState<PreviaTransferencia | null>(null);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [verificando, iniciarVerificacao] = useTransition();
  const [salvando, iniciarSalvar] = useTransition();

  function abrir(v: boolean) {
    setAberto(v);
    if (!v) {
      setDestino("");
      setMotivo("");
      setConfirmado(false);
      setPrevia(null);
      setErroPrevia(null);
    }
  }

  function escolher(id: string) {
    setDestino(id);
    setPrevia(null);
    setErroPrevia(null);
    iniciarVerificacao(async () => {
      const r = await verificarTrocaEmpresa({ colaboradorId, empresaDestinoId: id });
      if (r.ok) setPrevia(r.dados!);
      else setErroPrevia(r.erro);
    });
  }

  const motivoOk = motivo.trim().length >= 10;
  const liberado = !!previa && previa.bloqueios.length === 0 && confirmado && motivoOk && !verificando;
  const nomeDestino = empresas.find((e) => e.id === destino)?.nomeFantasia;

  function confirmar() {
    iniciarSalvar(async () => {
      const r = await trocarEmpresaColaborador({ colaboradorId, empresaDestinoId: destino, motivo });
      if (!r.ok) {
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      abrir(false);
      router.replace(comEmpresa(`/colaboradores/${colaboradorId}`, r.dados?.empresaId));
    });
  }

  return (
    <Dialog open={aberto} onOpenChange={abrir}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <ArrowRightLeft /> Trocar empresa
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Trocar empresa do cadastro</DialogTitle>
          <DialogDescription>
            Use só para corrigir um cadastro feito na empresa errada. O cadastro de {nome} é mantido, com o mesmo
            registro, dependentes, histórico e documentos. Para transferir um vínculo trabalhista de verdade, desligue
            o colaborador e faça a readmissão na nova empresa.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <Campo rotulo="Empresa de destino">
            <Select value={destino} onValueChange={escolher} disabled={salvando}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={empresas.length ? "Selecione" : "Nenhuma outra empresa ativa"} />
              </SelectTrigger>
              <SelectContent>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: e.corAba }} />
                    {e.nomeFantasia}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>

          {verificando && <Verificando />}
          {erroPrevia && <ListaBloqueios titulo="Não foi possível verificar" itens={[{ codigo: "erro", mensagem: erroPrevia }]} />}
          {previa && previa.bloqueios.length > 0 && <ListaBloqueios titulo="A troca não pode ser feita" itens={previa.bloqueios} />}
          {previa && previa.bloqueios.length === 0 && (
            <div className="rounded-lg border bg-muted px-4 py-3 text-sm">
              <p className="font-medium">O que será alterado</p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted-foreground">
                <li>O cadastro passa para {nomeDestino}.</li>
                <li>
                  {previa.matriculaNova
                    ? `A matrícula ${previa.matriculaAtual} já existe no destino; o cadastro recebe a matrícula ${previa.matriculaNova}.`
                    : previa.matriculaAtual
                      ? `A matrícula ${previa.matriculaAtual} é mantida.`
                      : "Sem matrícula."}
                </li>
                <li>
                  {previa.documentos
                    ? `${previa.documentos} ${previa.documentos === 1 ? "documento é copiado" : "documentos são copiados"} e conferidos no Storage antes da troca; os arquivos antigos são removidos depois.`
                    : "Nenhum documento no arquivo digital."}
                </li>
                {previa.alertas > 0 && <li>{previa.alertas} {previa.alertas === 1 ? "alerta acompanha" : "alertas acompanham"} o cadastro.</li>}
                {previa.admissao && <li>O processo de admissão vinculado também passa para a nova empresa.</li>}
                <li>A troca fica registrada no histórico e na auditoria das duas empresas.</li>
              </ul>
            </div>
          )}

          {previa && previa.bloqueios.length === 0 && (
            <>
              <Campo id="troca-motivo" rotulo="Motivo da correção" erro={motivo && !motivoOk ? "Mínimo de 10 caracteres." : undefined}>
                <Textarea id="troca-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={2} placeholder="Ex.: admissão lançada por engano na filial." />
              </Campo>
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox checked={confirmado} onCheckedChange={(v) => setConfirmado(v === true)} className="mt-0.5" />
                Confirmo que o cadastro foi registrado na empresa errada e que não se trata de uma transferência de vínculo trabalhista.
              </label>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => abrir(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={!liberado || salvando}>
            {salvando && <Loader2 className="animate-spin" />}
            Trocar empresa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Excluir colaborador ─────────────

export function ExcluirColaborador({ colaboradorId, nome, empresaId }: { colaboradorId: string; nome: string; empresaId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState("");
  const [previa, setPrevia] = useState<PreviaExclusao | null>(null);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [verificando, iniciarVerificacao] = useTransition();
  const [excluindo, iniciarExclusao] = useTransition();

  function abrir(v: boolean) {
    setAberto(v);
    setSenha("");
    setPrevia(null);
    setErroPrevia(null);
    if (v) {
      iniciarVerificacao(async () => {
        const r = await verificarExclusaoColaborador({ colaboradorId });
        if (r.ok) setPrevia(r.dados!);
        else setErroPrevia(r.erro);
      });
    }
  }

  const liberado = !!previa && previa.bloqueios.length === 0 && senha.length > 0;

  function confirmar() {
    iniciarExclusao(async () => {
      const r = await excluirColaborador({ colaboradorId, senha });
      if (!r.ok) {
        setSenha("");
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      router.push(comEmpresa("/colaboradores", r.dados?.empresaId ?? empresaId));
    });
  }

  const r = previa?.removidos;

  return (
    <Dialog open={aberto} onOpenChange={abrir}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 /> Excluir colaborador
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Excluir {nome}?</DialogTitle>
          <DialogDescription>
            A exclusão é permanente e só vale para cadastros sem movimentação trabalhista. Ela é impedida quando
            houver documentos, processo de admissão, férias, afastamentos, rescisão, apuração de ponto, alertas já
            tratados, histórico além do registro inicial, arquivos no Storage ou quando o vínculo estiver desligado.
          </DialogDescription>
        </DialogHeader>

        {verificando && <Verificando />}
        {erroPrevia && <ListaBloqueios titulo="Não foi possível verificar" itens={[{ codigo: "erro", mensagem: erroPrevia }]} />}
        {previa && previa.bloqueios.length > 0 && <ListaBloqueios titulo="Este cadastro não pode ser excluído" itens={previa.bloqueios} />}
        {previa && previa.bloqueios.length === 0 && r && (
          <div className="grid gap-4">
            <div className="rounded-lg border bg-muted px-4 py-3 text-sm">
              <p className="font-medium">Também serão removidos</p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted-foreground">
                <li>{r.dependentes} {r.dependentes === 1 ? "dependente" : "dependentes"}</li>
                <li>{r.historico} {r.historico === 1 ? "registro" : "registros"} de histórico inicial</li>
                <li>{r.periodos} {r.periodos === 1 ? "período aquisitivo" : "períodos aquisitivos"} sem férias</li>
                <li>{r.alertas} {r.alertas === 1 ? "alerta pendente" : "alertas pendentes"}</li>
              </ul>
              <p className="mt-2 text-muted-foreground">A auditoria é preservada e nenhum arquivo do Storage é apagado.</p>
            </div>
            <Campo id="excluir-senha" rotulo="Para confirmar, digite a sua senha de acesso">
              <Input
                id="excluir-senha"
                type="password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && liberado && !excluindo) confirmar();
                }}
                autoComplete="current-password"
              />
            </Campo>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => abrir(false)} disabled={excluindo}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={confirmar} disabled={!liberado || excluindo}>
            {excluindo && <Loader2 className="animate-spin" />}
            Excluir definitivamente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
