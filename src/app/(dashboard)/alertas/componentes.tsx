"use client";

import { useTransition } from "react";
import { Check, EyeOff, Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { StatusAlerta } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { atualizarStatusAlerta, recalcularAlertas } from "./actions";

export function Recalcular({ empresaId }: { empresaId: string | null }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pendente}
      onClick={() =>
        iniciar(async () => {
          const r = await recalcularAlertas({ empresaId: empresaId ?? "" });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar alertas
    </Button>
  );
}

export function AcoesAlerta({ id, status, titulo }: { id: string; status: StatusAlerta; titulo: string }) {
  const [pendente, iniciar] = useTransition();
  const mudar = (novo: StatusAlerta) =>
    iniciar(async () => {
      const r = await atualizarStatusAlerta({ id, status: novo, motivo: "" });
      if (r.ok) toast.success(r.mensagem);
      else toast.error(r.erro);
    });
  if (status !== "PENDENTE") {
    return (
      <Button size="sm" variant="ghost" disabled={pendente} onClick={() => mudar("PENDENTE")}>
        {pendente ? <Loader2 className="animate-spin" /> : <RotateCcw />} Reabrir
      </Button>
    );
  }
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="outline" disabled={pendente} onClick={() => mudar("CONCLUIDO")}>
        {pendente ? <Loader2 className="animate-spin" /> : <Check />} Concluir
      </Button>
      <DialogoConfirmacao
        gatilho={
          <Button size="icon-sm" variant="ghost" aria-label={`Ignorar: ${titulo}`}>
            <EyeOff />
          </Button>
        }
        titulo="Ignorar alerta?"
        descricao={titulo}
        rotuloConfirmar="Ignorar"
        motivo={{ rotulo: "Por que este alerta não se aplica?" }}
        executar={(motivo) => atualizarStatusAlerta({ id, status: "IGNORADO", motivo })}
      />
    </div>
  );
}
