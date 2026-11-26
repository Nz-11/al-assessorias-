"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Resultado = { ok: true; mensagem?: string } | { ok: false; erro: string; campos?: Record<string, string[]> };

/**
 * Confirmação antes de uma ação (sem confirm() do navegador).
 * Com `motivo`, pede um texto obrigatório que é passado para a ação.
 */
export function DialogoConfirmacao({
  gatilho,
  titulo,
  descricao,
  rotuloConfirmar,
  destrutivo,
  motivo,
  executar,
}: {
  gatilho: React.ReactNode;
  titulo: string;
  descricao?: React.ReactNode;
  rotuloConfirmar: string;
  destrutivo?: boolean;
  motivo?: { rotulo: string; minimo?: number };
  executar: (motivo: string) => Promise<Resultado>;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [pendente, iniciar] = useTransition();
  const minimo = motivo?.minimo ?? 3;
  const invalido = !!motivo && texto.trim().length < minimo;

  function confirmar() {
    iniciar(async () => {
      const r = await executar(texto.trim());
      if (!r.ok) {
        toast.error(Object.values(r.campos ?? {})[0]?.[0] ?? r.erro);
        return;
      }
      toast.success(r.mensagem ?? "Feito.");
      setAberto(false);
      setTexto("");
    });
  }

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>{gatilho}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descricao && <DialogDescription>{descricao}</DialogDescription>}
        </DialogHeader>
        {motivo && (
          <div className="grid gap-1.5">
            <Label htmlFor="motivo-confirmacao">{motivo.rotulo}</Label>
            <Textarea id="motivo-confirmacao" value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={500} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button variant={destrutivo ? "destructive" : "default"} onClick={confirmar} disabled={pendente || invalido}>
            {pendente && <Loader2 className="animate-spin" />}
            {rotuloConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
