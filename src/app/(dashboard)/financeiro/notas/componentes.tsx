"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FilePlus2, Link2, Loader2, Paperclip, Pencil, Receipt, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo, aplicarErros } from "@/components/form/campo";
import { formatarMoeda } from "@/lib/datas";
import { chaveAcessoValida, formatarDocumento, MODELOS_NOTA, partesDaChave, ROTULO_PARTE, ROTULO_TIPO_NOTA, TIPOS_NOTA } from "@/lib/notas";
import { soDigitos } from "@/lib/validacao/documentos";
import { schemaNotaFiscal, type DadosNotaFiscal } from "@/lib/validacao/financeiro-extra";
import { desvincularNotaLancamento, gerarLancamentoDaNota, salvarNotaFiscal, vincularNotaLancamento } from "./actions";

type Empresa = { id: string; nome: string; cnpj: string };

export function FormNota({ empresas, empresaPadrao, nota, desativado }: { empresas: Empresa[]; empresaPadrao: string | null; nota?: DadosNotaFiscal & { id: string }; desativado?: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const inicial = empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : "");
  const cnpjDe = (id: string) => formatarDocumento(empresas.find((e) => e.id === id)?.cnpj ?? "");
  const vazio: DadosNotaFiscal = {
    empresaId: inicial,
    tipo: "ENTRADA",
    modelo: "NF-e",
    numero: "",
    serie: "",
    chaveAcesso: "",
    cnpjEmitente: "",
    cnpjDestinatario: cnpjDe(inicial),
    nomeParte: "",
    emissao: "",
    vencimento: "",
    valorTotal: "",
    observacao: "",
  };
  const form = useForm<DadosNotaFiscal>({ resolver: zodResolver(schemaNotaFiscal), defaultValues: nota ?? vazio });
  const { register, control, handleSubmit, formState, setError, setValue, reset, getValues } = form;
  const e = formState.errors;
  const tipo = useWatch({ control, name: "tipo" });
  if (desativado) {
    return (
      <Button disabled title={desativado}>
        <FilePlus2 /> Nova nota
      </Button>
    );
  }
  // Preenche emitente/número/série a partir da chave (o usuário confere antes de salvar).
  function lerChave(v: string) {
    if (!chaveAcessoValida(v)) return;
    const p = partesDaChave(v);
    if (!getValues("cnpjEmitente")) setValue("cnpjEmitente", formatarDocumento(p.cnpjEmitente));
    if (!getValues("numero")) setValue("numero", p.numero);
    if (!getValues("serie")) setValue("serie", p.serie);
    const modelo = { "55": "NF-e", "65": "NFC-e", "57": "CT-e" }[p.modelo];
    if (modelo) setValue("modelo", modelo as DadosNotaFiscal["modelo"]);
  }
  const enviar = handleSubmit((d) =>
    iniciar(async () => {
      const r = await salvarNotaFiscal(d);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!nota) reset(vazio);
    }),
  );
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        {nota ? (
          <Button size="sm" variant="ghost">
            <Pencil /> Editar
          </Button>
        ) : (
          <Button>
            <FilePlus2 /> Nova nota
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{nota ? "Editar nota fiscal" : "Registrar nota fiscal"}</DialogTitle>
          <DialogDescription>Cadastro para controle. O sistema não emite nem consulta notas na SEFAZ.</DialogDescription>
        </DialogHeader>
        <form id="form-nota" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-4">
          {empresas.length > 1 && !nota && (
            <Campo rotulo="Empresa" erro={e.empresaId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="empresaId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      setValue(getValues("tipo") === "ENTRADA" ? "cnpjDestinatario" : "cnpjEmitente", cnpjDe(v));
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!e.empresaId}>
                      <SelectValue placeholder="Selecione" />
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
          <Campo rotulo="Tipo" className={empresas.length > 1 && !nota ? "sm:col-span-1" : "sm:col-span-2"}>
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v);
                    const cnpj = cnpjDe(getValues("empresaId"));
                    // A empresa ocupa o lado correspondente ao tipo.
                    if (v === "ENTRADA") {
                      setValue("cnpjDestinatario", cnpj);
                      if (soDigitos(getValues("cnpjEmitente")) === soDigitos(cnpj)) setValue("cnpjEmitente", "");
                    } else {
                      setValue("cnpjEmitente", cnpj);
                      if (soDigitos(getValues("cnpjDestinatario")) === soDigitos(cnpj)) setValue("cnpjDestinatario", "");
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_NOTA.map((t) => (
                      <SelectItem key={t} value={t}>
                        {ROTULO_TIPO_NOTA[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo rotulo="Modelo">
            <Controller
              control={control}
              name="modelo"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODELOS_NOTA.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="n-chave" rotulo="Chave de acesso (quando houver)" erro={e.chaveAcesso?.message} className="sm:col-span-4" dica="44 dígitos. Ao colar, emitente, número e série são sugeridos.">
            <Input id="n-chave" inputMode="numeric" aria-invalid={!!e.chaveAcesso} {...register("chaveAcesso", { onChange: (ev) => lerChave(ev.target.value) })} />
          </Campo>
          <Campo id="n-num" rotulo="Número" erro={e.numero?.message}>
            <Input id="n-num" inputMode="numeric" aria-invalid={!!e.numero} {...register("numero")} />
          </Campo>
          <Campo id="n-serie" rotulo="Série" erro={e.serie?.message}>
            <Input id="n-serie" {...register("serie")} />
          </Campo>
          <Campo id="n-emissao" rotulo="Emissão" erro={e.emissao?.message}>
            <Input id="n-emissao" type="date" aria-invalid={!!e.emissao} {...register("emissao")} />
          </Campo>
          <Campo id="n-venc" rotulo="Vencimento" erro={e.vencimento?.message}>
            <Input id="n-venc" type="date" {...register("vencimento")} />
          </Campo>
          <Campo id="n-emit" rotulo="CNPJ/CPF do emitente" erro={e.cnpjEmitente?.message} className="sm:col-span-2">
            <Input id="n-emit" inputMode="numeric" aria-invalid={!!e.cnpjEmitente} {...register("cnpjEmitente")} />
          </Campo>
          <Campo id="n-dest" rotulo="CNPJ/CPF do destinatário" erro={e.cnpjDestinatario?.message} className="sm:col-span-2">
            <Input id="n-dest" inputMode="numeric" aria-invalid={!!e.cnpjDestinatario} {...register("cnpjDestinatario")} />
          </Campo>
          <Campo id="n-parte" rotulo={ROTULO_PARTE[tipo]} erro={e.nomeParte?.message} className="sm:col-span-3">
            <Input id="n-parte" aria-invalid={!!e.nomeParte} {...register("nomeParte")} />
          </Campo>
          <Campo id="n-valor" rotulo="Valor total (R$)" erro={e.valorTotal?.message}>
            <Input id="n-valor" inputMode="decimal" placeholder="0,00" aria-invalid={!!e.valorTotal} {...register("valorTotal")} />
          </Campo>
          <Campo id="n-obs" rotulo="Observações" erro={e.observacao?.message} className="sm:col-span-4">
            <Textarea id="n-obs" rows={2} maxLength={500} {...register("observacao")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-nota" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GerarLancamento({
  notaId,
  saldo,
  tipo,
  vencimentoPadrao,
  categorias,
  contas,
  centros,
}: {
  notaId: string;
  saldo: number;
  tipo: "ENTRADA" | "SAIDA";
  vencimentoPadrao: string;
  categorias: string[];
  contas: { id: string; nome: string }[];
  centros: { id: string; nome: string }[];
}) {
  const [aberto, setAberto] = useState(false);
  const [categoria, setCategoria] = useState("");
  const [vencimento, setVencimento] = useState(vencimentoPadrao);
  const [conta, setConta] = useState("");
  const [centro, setCentro] = useState("");
  const [pendente, iniciar] = useTransition();
  const opcional = (valor: string, set: (v: string) => void, itens: { id: string; nome: string }[], vazio: string, rotulo: string) =>
    itens.length > 0 && (
      <div className="grid gap-1">
        <Label className="text-xs">{rotulo}</Label>
        <Select value={valor || "__n"} onValueChange={(v) => set(v === "__n" ? "" : v)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__n">{vazio}</SelectItem>
            {itens.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                {i.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Receipt /> {tipo === "ENTRADA" ? "Gerar conta a pagar" : "Gerar conta a receber"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tipo === "ENTRADA" ? "Gerar conta a pagar" : "Gerar conta a receber"}</DialogTitle>
          <DialogDescription>Cria um lançamento pendente de {formatarMoeda(saldo)} (saldo ainda não lançado da nota), vinculado a ela.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Categoria</Label>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger className="w-full">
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
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`venc-${notaId}`} className="text-xs">
              Vencimento
            </Label>
            <Input id={`venc-${notaId}`} type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
          </div>
          {opcional(conta, setConta, contas, "Sem conta definida", "Conta bancária (opcional)")}
          {opcional(centro, setCentro, centros, "Sem centro de custo", "Centro de custo (opcional)")}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || !categoria || !vencimento}
            onClick={() =>
              iniciar(async () => {
                const r = await gerarLancamentoDaNota({ notaFiscalId: notaId, categoria, vencimento, contaBancariaId: conta, centroCustoId: centro });
                if (!r.ok) {
                  toast.error(r.campos ? Object.values(r.campos)[0]?.[0] ?? r.erro : r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Gerar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VincularLancamento({ notaId, opcoes }: { notaId: string; opcoes: { id: string; rotulo: string }[] }) {
  const [aberto, setAberto] = useState(false);
  const [id, setId] = useState("");
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" disabled={opcoes.length === 0} title={opcoes.length === 0 ? "Nenhum lançamento compatível sem nota" : undefined}>
          <Link2 /> Vincular lançamento
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Vincular a lançamento existente</DialogTitle>
          <DialogDescription>Mesma empresa, mesmo sentido (nota recebida → despesa; emitida → receita), sem outra nota vinculada.</DialogDescription>
        </DialogHeader>
        <Select value={id} onValueChange={setId}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Escolha o lançamento" />
          </SelectTrigger>
          <SelectContent>
            {opcoes.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                {o.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || !id}
            onClick={() =>
              iniciar(async () => {
                const r = await vincularNotaLancamento({ notaFiscalId: notaId, lancamentoId: id });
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
            Vincular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Desvincular({ lancamentoId }: { lancamentoId: string }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label="Desvincular lançamento"
      disabled={pendente}
      onClick={() =>
        iniciar(async () => {
          const r = await desvincularNotaLancamento({ lancamentoId });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <Unlink />}
    </Button>
  );
}

export function AnexarArquivo({ notaId, indisponivel }: { notaId: string; indisponivel?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept=".xml,.pdf,application/pdf,application/xml,text/xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const fd = new FormData();
          fd.set("arquivo", f);
          iniciar(async () => {
            try {
              const r = (await (await fetch(`/api/financeiro/notas/${notaId}/arquivos`, { method: "POST", body: fd })).json()) as { ok: boolean; erro?: string; mensagem?: string };
              if (!r.ok) toast.error(r.erro ?? "Falha no envio.");
              else {
                toast.success(r.mensagem ?? "Arquivo anexado.");
                router.refresh();
              }
            } catch {
              toast.error("Falha de conexão no envio.");
            }
            if (ref.current) ref.current.value = "";
          });
        }}
      />
      <Button size="sm" variant="ghost" disabled={!!indisponivel || pendente} title={indisponivel} onClick={() => ref.current?.click()}>
        {pendente ? <Loader2 className="animate-spin" /> : <Paperclip />} XML/PDF
      </Button>
    </>
  );
}
