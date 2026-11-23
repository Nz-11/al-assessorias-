"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/status-badge";
import { ROTULO_FOLHA, STATUS_FOLHA, TOM_FOLHA } from "@/lib/rotulos";
import { alterarStatusFolha } from "../actions";

type Status = (typeof STATUS_FOLHA)[number];

export function SeletorFolha({ empresaId, competencia, status }: { empresaId: string; competencia: string; status: Status }) {
  const [pendente, iniciar] = useTransition();
  const [otimista, setOtimista] = useOptimistic(status);

  return (
    <Select
      value={otimista}
      disabled={pendente}
      onValueChange={(v) =>
        iniciar(async () => {
          setOtimista(v as Status);
          const r = await alterarStatusFolha({ empresaId, competencia, status: v });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      <SelectTrigger className="h-8 w-48" aria-label="Status da folha">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUS_FOLHA.map((s) => (
          <SelectItem key={s} value={s}>
            <StatusBadge tom={TOM_FOLHA[s]}>{ROTULO_FOLHA[s]}</StatusBadge>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
