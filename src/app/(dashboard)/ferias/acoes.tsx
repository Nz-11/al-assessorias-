"use client";

import { useTransition } from "react";
import { ArrowRight, Ban, CalendarClock, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import type { StatusFerias } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { DialogoData } from "@/components/dialogo-data";
import { PROXIMO_STATUS_FERIAS, ROTULO_ACAO_FERIAS } from "@/lib/ferias";
import { alterarStatusFerias, cancelarFerias, prorrogarAfastamento, registrarRetorno } from "./actions";

export function AcoesFerias({ id, status, nome, podeIniciar }: { id: string; status: StatusFerias; nome: string; podeIniciar: boolean }) {
  const [pendente, iniciar] = useTransition();
  const proximo = PROXIMO_STATUS_FERIAS[status];
  const cancelavel = status === "PROGRAMADA" || status === "AVISADA" || status === "PAGA";
  const bloqueado = proximo === "EM_GOZO" && !podeIniciar;
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {proximo && (
        <Button
          size="sm"
          variant="outline"
          disabled={pendente || bloqueado}
          title={bloqueado ? "O gozo ainda não começou" : undefined}
          onClick={() =>
            iniciar(async () => {
              const r = await alterarStatusFerias({ id, para: proximo as "AVISADA" | "PAGA" | "EM_GOZO" | "CONCLUIDA" });
              if (r.ok) toast.success(r.mensagem);
              else toast.error(r.erro);
            })
          }
        >
          {pendente ? <Loader2 className="animate-spin" /> : <ArrowRight />}
          {ROTULO_ACAO_FERIAS[proximo]}
        </Button>
      )}
      {cancelavel && (
        <DialogoConfirmacao
          gatilho={
            <Button size="icon-sm" variant="ghost" aria-label={`Cancelar férias de ${nome}`}>
              <Ban />
            </Button>
          }
          titulo="Cancelar férias?"
          descricao={`As férias de ${nome} deixam de contar no saldo. O registro fica no histórico.`}
          rotuloConfirmar="Cancelar férias"
          destrutivo
          motivo={{ rotulo: "Motivo" }}
          executar={(motivo) => cancelarFerias({ id, motivo })}
        />
      )}
    </div>
  );
}

export function AcoesAfastamento({ id, nome, inicioIso, retornoPrevistoIso, hojeIso }: { id: string; nome: string; inicioIso: string; retornoPrevistoIso: string; hojeIso: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <DialogoData
        gatilho={
          <Button size="sm" variant="ghost">
            <CalendarClock /> Prorrogar
          </Button>
        }
        titulo="Alterar retorno previsto"
        descricao={nome}
        rotulo="Novo retorno previsto"
        inicial={retornoPrevistoIso || hojeIso}
        min={inicioIso}
        rotuloConfirmar="Salvar"
        executar={(data) => prorrogarAfastamento({ id, retornoPrevisto: data })}
      />
      <DialogoData
        gatilho={
          <Button size="sm" variant="outline">
            <LogIn /> Registrar retorno
          </Button>
        }
        titulo="Registrar retorno"
        descricao={`${nome} volta ao trabalho e deixa de constar como afastado(a).`}
        rotulo="Data do retorno"
        inicial={hojeIso}
        min={inicioIso}
        max={hojeIso}
        rotuloConfirmar="Registrar retorno"
        executar={(data) => registrarRetorno({ id, retornoEfetivo: data })}
      />
    </div>
  );
}
