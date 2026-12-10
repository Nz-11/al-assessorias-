"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import type { TipoDocumento } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo } from "@/components/form/campo";
import { formatarTamanho, ROTULO_TIPO_DOCUMENTO, TAMANHO_MAXIMO, TIPOS_COM_VALIDADE, TIPOS_DOCUMENTO } from "@/lib/documentos";
import { atualizarDocumento, excluirDocumento } from "./actions";

export type OpcaoEmpresa = { id: string; nome: string };
export type OpcaoColaborador = { id: string; nome: string; empresaId: string };

/** Envio de documento. Desativado (com o motivo) quando o Storage não está pronto. */
export function EnviarDocumento({
  empresas,
  colaboradores,
  empresaPadrao,
  colaboradorPadrao,
  solicitacaoId,
  indisponivel,
  rotulo = "Enviar documento",
  variante = "default",
}: {
  empresas: OpcaoEmpresa[];
  colaboradores: OpcaoColaborador[];
  empresaPadrao?: string | null;
  colaboradorPadrao?: string;
  solicitacaoId?: string;
  indisponivel?: string;
  rotulo?: string;
  variante?: "default" | "outline";
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const [erros, setErros] = useState<Record<string, string>>({});
  const inicialEmpresa = empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : "");
  const [empresaId, setEmpresaId] = useState(inicialEmpresa);
  const [colaboradorId, setColaboradorId] = useState(colaboradorPadrao ?? "");
  const [tipo, setTipo] = useState<TipoDocumento | "">("");
  const [nome, setNome] = useState("");
  const [validade, setValidade] = useState("");
  const [assinatura, setAssinatura] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const inputArquivo = useRef<HTMLInputElement>(null);

  if (indisponivel) {
    return (
      <Button variant={variante} disabled title={indisponivel}>
        <Upload /> {rotulo}
      </Button>
    );
  }

  function limpar() {
    setEmpresaId(inicialEmpresa);
    setColaboradorId(colaboradorPadrao ?? "");
    setTipo("");
    setNome("");
    setValidade("");
    setAssinatura(false);
    setArquivo(null);
    setErros({});
    if (inputArquivo.current) inputArquivo.current.value = "";
  }

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!empresaId) e.empresaId = "Selecione a empresa.";
    if (!tipo) e.tipo = "Selecione o tipo.";
    if (nome.trim().length < 2) e.nome = "Informe um nome.";
    if (!arquivo) e.arquivo = "Selecione o arquivo.";
    else if (arquivo.size > TAMANHO_MAXIMO) e.arquivo = "Arquivo acima de 10 MB.";
    setErros(e);
    if (Object.keys(e).length) return;
    const fd = new FormData();
    fd.set("empresaId", empresaId);
    fd.set("colaboradorId", colaboradorId);
    fd.set("solicitacaoId", solicitacaoId ?? "");
    fd.set("tipo", tipo);
    fd.set("nome", nome.trim());
    fd.set("validade", validade);
    fd.set("assinaturaPendente", String(assinatura));
    fd.set("arquivo", arquivo!);
    iniciar(async () => {
      try {
        const r = await fetch("/api/documentos", { method: "POST", body: fd });
        const j = (await r.json()) as { ok: boolean; erro?: string; mensagem?: string; campos?: Record<string, string[]> };
        if (!j.ok) {
          setErros(Object.fromEntries(Object.entries(j.campos ?? {}).map(([k, v]) => [k, v[0]])));
          toast.error(j.erro ?? "Falha no envio.");
          return;
        }
        toast.success(j.mensagem ?? "Documento enviado.");
        setAberto(false);
        limpar();
        router.refresh();
      } catch {
        toast.error("Falha de conexão no envio. Tente novamente.");
      }
    });
  }

  const doEmpresa = colaboradores.filter((c) => c.empresaId === empresaId);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) limpar();
      }}
    >
      <DialogTrigger asChild>
        <Button variant={variante}>
          <Upload /> {rotulo}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enviar documento</DialogTitle>
          <DialogDescription>PDF, JPG ou PNG de até 10 MB. O arquivo fica em armazenamento privado.</DialogDescription>
        </DialogHeader>
        <form id="form-documento" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          {empresas.length > 1 && (
            <Campo rotulo="Empresa" erro={erros.empresaId} className="sm:col-span-2">
              <Select
                value={empresaId}
                onValueChange={(v) => {
                  setEmpresaId(v);
                  setColaboradorId("");
                }}
              >
                <SelectTrigger className="w-full">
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
          )}
          <Campo rotulo="Colaborador" className="sm:col-span-2" dica="Em branco = documento da empresa.">
            <Select value={colaboradorId || "__empresa"} onValueChange={(v) => setColaboradorId(v === "__empresa" ? "" : v)} disabled={!empresaId}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__empresa">Documento da empresa</SelectItem>
                {doEmpresa.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <Campo rotulo="Tipo" erro={erros.tipo}>
            <Select value={tipo} onValueChange={(v) => setTipo(v as TipoDocumento)}>
              <SelectTrigger className="w-full" aria-invalid={!!erros.tipo}>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {TIPOS_DOCUMENTO.map((t) => (
                  <SelectItem key={t} value={t}>
                    {ROTULO_TIPO_DOCUMENTO[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <Campo id="doc-nome" rotulo="Nome" erro={erros.nome}>
            <Input id="doc-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} aria-invalid={!!erros.nome} />
          </Campo>
          <Campo id="doc-validade" rotulo={`Validade${tipo && TIPOS_COM_VALIDADE.includes(tipo) ? "" : " (opcional)"}`} erro={erros.validade}>
            <Input id="doc-validade" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} />
          </Campo>
          <Campo rotulo="Assinatura">
            <label className="flex h-8 items-center gap-2 text-sm">
              <Switch checked={assinatura} onCheckedChange={setAssinatura} /> {assinatura ? "Pendente" : "Não requer / assinado"}
            </label>
          </Campo>
          <Campo id="doc-arquivo" rotulo="Arquivo" erro={erros.arquivo} className="sm:col-span-2" dica={arquivo ? `${arquivo.name} · ${formatarTamanho(arquivo.size)}` : undefined}>
            <Input
              id="doc-arquivo"
              ref={inputArquivo}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              aria-invalid={!!erros.arquivo}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setArquivo(f);
                if (f && !nome) setNome(f.name.replace(/\.[^.]+$/, "").slice(0, 120));
              }}
            />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-documento" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditarDocumento({ id, nome, validade, assinaturaPendente }: { id: string; nome: string; validade: string; assinaturaPendente: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState(validade);
  const [assinatura, setAssinatura] = useState(assinaturaPendente);
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) {
          setData(validade);
          setAssinatura(assinaturaPendente);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={`Editar ${nome}`}>
          <Pencil />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Editar documento</DialogTitle>
          <DialogDescription>{nome}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`val-${id}`}>Validade</Label>
            <Input id={`val-${id}`} type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={assinatura} onCheckedChange={setAssinatura} /> Assinatura pendente
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente}
            onClick={() =>
              iniciar(async () => {
                const r = await atualizarDocumento({ id, validade: data, assinaturaPendente: assinatura });
                if (!r.ok) {
                  toast.error(r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Apagar documento (equipe): confirma com a senha. O servidor recusa documentos já assinados. */
export function ExcluirDocumento({ id, nome }: { id: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();

  function confirmar() {
    iniciar(async () => {
      setErro("");
      const r = await excluirDocumento({ id, senha });
      if (!r.ok) {
        setSenha("");
        if (r.campos?.senha) setErro(r.campos.senha[0]);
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
        setSenha("");
        setErro("");
      }}
    >
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Apagar ${nome}`} title="Apagar documento">
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Apagar “{nome}”?</DialogTitle>
          <DialogDescription>
            O registro e o arquivo são apagados de forma permanente; fica só o registro na auditoria. Pedidos de assinatura não concluídos deste documento também são removidos.
            Documentos já assinados não podem ser apagados.
          </DialogDescription>
        </DialogHeader>
        <Campo id={`apagar-doc-${id}`} rotulo="Para confirmar, digite a sua senha de acesso" erro={erro}>
          <Input
            id={`apagar-doc-${id}`}
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && senha && !pendente) confirmar();
            }}
            aria-invalid={!!erro}
          />
        </Campo>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)} disabled={pendente}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={confirmar} disabled={!senha || pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Apagar definitivamente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
