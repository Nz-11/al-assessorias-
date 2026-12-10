import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CalendarClock, Plus, Users } from "lucide-react";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { db } from "@/lib/db";
import { hoje, somarDias } from "@/lib/datas";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { EstadoVazio } from "@/components/estado-vazio";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Visão geral" };

function CardIndicador({ titulo, valor, icone: Icone }: { titulo: string; valor: number; icone: typeof Users }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{titulo}</CardTitle>
        <Icone className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="tabular text-3xl font-semibold">{valor}</div>
      </CardContent>
    </Card>
  );
}

export default async function VisaoGeral({ searchParams }: PageProps<"/visao-geral">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);

  const [colaboradores, prazos] = await Promise.all([
    db.colaborador.count({ where: { ...whereEmpresa(escopo), situacao: { not: "DESLIGADO" } } }),
    db.alerta.count({
      where: { ...whereEmpresa(escopo), status: "PENDENTE", vencimento: { lte: somarDias(hoje(), 3) } },
    }),
  ]);

  const selecionada = escopo.todas
    ? "Todas as empresas"
    : escopo.empresas.find((e) => e.id === escopo.empresaId)?.nomeFantasia;

  return (
    <>
      <CabecalhoPagina
        titulo={`Olá, ${usuario.nome.split(" ")[0]}`}
        descricao={
          <>
            {ROTULO_PERFIL[usuario.perfil]} · {selecionada ?? "Nenhuma empresa vinculada"}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CardIndicador titulo="Empresas no seu acesso" valor={escopo.empresas.length} icone={Building2} />
        <CardIndicador titulo="Colaboradores" valor={colaboradores} icone={Users} />
        <CardIndicador titulo="Prazos em até 3 dias" valor={prazos} icone={CalendarClock} />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Empresas visíveis para o seu perfil</CardTitle>
        </CardHeader>
        <CardContent>
          {escopo.empresas.length === 0 ? (
            usuario.perfil === "ADMIN" ? (
              <EstadoVazio
                icone={Building2}
                titulo="Nenhuma empresa cadastrada ainda"
                descricao="Comece cadastrando a primeira empresa cliente."
                className="py-8"
              >
                <Button asChild className="mt-2">
                  <Link href="/empresas">
                    <Plus /> Cadastrar empresa
                  </Link>
                </Button>
              </EstadoVazio>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma empresa vinculada ao seu usuário.</p>
            )
          ) : (
            <ul className="divide-y">
              {escopo.empresas.map((e) => (
                <li key={e.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: e.corAba }} />
                    {e.nomeFantasia}
                  </span>
                  {escopo.empresaIds.includes(e.id) ? (
                    <StatusBadge tom="ok">No filtro atual</StatusBadge>
                  ) : (
                    <StatusBadge tom="neutro">Fora do filtro</StatusBadge>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            O painel completo (prazos, férias a vencer, folha por empresa e solicitações) chega na etapa 6.
          </p>
        </CardContent>
      </Card>
    </>
  );
}
