"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Resultado = { ok: true; mensagem?: string } | { ok: false; erro: string; campos?: Record<string, string[]> };

/** Diálogo que pede uma data e executa a ação com ela. */
export function DialogoData({
  gatilho,
  titulo,
  descricao,
  rotulo,
  inicial,
  min,
  max,
  rotuloConfirmar,
  executar,
}: {
  gatilho: React.ReactNode;
  titulo: string;
  descricao?: string;
  rotulo: string;
  inicial: string;
  min?: string;
  max?: string;
  rotuloConfirmar: string;
  executar: (data: string) => Promise<Resultado>;
}) {
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState(inicial);
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) setData(inicial);
      }}
    >
      <DialogTrigger asChild>{gatilho}</DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descricao && <DialogDescription>{descricao}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="dialogo-data">{rotulo}</Label>
          <Input id="dialogo-data" type="date" value={data} min={min} max={max} onChange={(e) => setData(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || !data}
            onClick={() =>
              iniciar(async () => {
                const r = await executar(data);
                if (!r.ok) {
                  toast.error(Object.values(r.campos ?? {})[0]?.[0] ?? r.erro);
                  return;
                }
                toast.success(r.mensagem ?? "Feito.");
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            {rotuloConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
