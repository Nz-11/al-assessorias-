import type { Metadata } from "next";
import { Info } from "lucide-react";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { hoje, paraIso } from "@/lib/datas";
import { TODAS } from "@/lib/empresa-param";
import { lerMes, mesDeData, mesIso } from "@/lib/periodo";
import { eventosDoMes } from "@/lib/dal/calendario";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { NavegacaoMes } from "@/components/navegacao-mes";
import { CalendarioMensal } from "./calendario-mensal";

export const metadata: Metadata = { title: "Calendário" };

export default async function Pagina({ searchParams }: PageProps<"/calendario">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const dataHoje = hoje();
  const atual = mesDeData(dataHoje);
  const mes = lerMes(sp.mes, atual);
  const { eventos, avisos } = await eventosDoMes(usuario, escopo, mes);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;

  return (
    <>
      <CabecalhoPagina
        titulo="Calendário"
        descricao={nomeDoEscopo(escopo)}
        acoes={<NavegacaoMes caminho="/calendario" empresa={selecionada} mes={mes} atual={atual} />}
      />

      {escopo.empresas.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Nenhuma empresa vinculada ao seu usuário.
        </div>
      ) : (
        <>
          {(avisos.length > 0 || !eEquipe(usuario)) && (
            <div className="mb-4 flex gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0" />
              <div className="space-y-0.5">
                {!eEquipe(usuario) && <p>Exibindo obrigações e feriados das empresas do seu acesso.</p>}
                {avisos.map((a) => (
                  <p key={a}>{a}</p>
                ))}
              </div>
            </div>
          )}
          {/* key: ao trocar de mês ou empresa, filtros e dia selecionado recomeçam */}
          <CalendarioMensal key={`${selecionada}-${mesIso(mes)}`} ano={mes.ano} mes={mes.mes} hojeIso={paraIso(dataHoje)} eventos={eventos} />
        </>
      )}
    </>
  );
}
