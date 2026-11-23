import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { db } from "@/lib/db";
import { agora, formatarDataHora, formatarMoeda } from "@/lib/datas";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormSalarioFamilia } from "./form-salario-familia";

export const metadata: Metadata = { title: "Parâmetros legais" };

const paraCampo = (v: { toString(): string }) => Number(v.toString()).toLocaleString("pt-BR", { minimumFractionDigits: 2 });

export default async function Pagina() {
  await exigirPerfil("ADMIN");
  const anoAtual = agora().getFullYear();
  const linhas = await db.parametroSalarioFamilia.findMany({ orderBy: { ano: "desc" } });
  const temAtual = linhas.some((l) => l.ano === anoAtual);
  const proximoAno = temAtual ? Math.max(...linhas.map((l) => l.ano)) + 1 : anoAtual;

  return (
    <>
      <CabecalhoPagina titulo="Parâmetros legais" descricao="Valores que mudam todo ano por portaria. Atualize em janeiro." />

      {!temAtual && (
        <div className="mb-4 rounded-lg border border-critico/30 bg-critico-bg px-4 py-3 text-sm text-critico">
          Faltam os parâmetros de salário-família de {anoAtual}. Enquanto isso, não é possível marcar dependentes para
          salário-família.
        </div>
      )}

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-4">
          <div>
            <CardTitle className="text-base">Salário-família</CardTitle>
            <CardDescription>
              Cota por filho, enteado ou tutelado menor de 14 anos, para quem recebe até o limite.
            </CardDescription>
          </div>
          <FormSalarioFamilia proximoAno={proximoAno} />
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Ano</TableHead>
              <TableHead className="text-right">Cota</TableHead>
              <TableHead className="text-right">Limite</TableHead>
              <TableHead className="hidden md:table-cell">Norma</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                  Nenhum ano cadastrado.
                </TableCell>
              </TableRow>
            )}
            {linhas.map((l) => (
              <TableRow key={l.ano}>
                <TableCell className="pl-4">
                  <span className="flex items-center gap-2">
                    <span className="tabular font-medium">{l.ano}</span>
                    {l.ano === anoAtual && <StatusBadge tom="ok">Vigente</StatusBadge>}
                  </span>
                </TableCell>
                <TableCell className="tabular text-right">{formatarMoeda(l.cota)}</TableCell>
                <TableCell className="tabular text-right">{formatarMoeda(l.limiteRemuneracao)}</TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                  {l.norma ?? "—"}
                  <span className="block text-xs">Atualizado em {formatarDataHora(l.atualizadoEm)}</span>
                </TableCell>
                <TableCell>
                  <FormSalarioFamilia
                    proximoAno={proximoAno}
                    valores={{
                      anoOriginal: l.ano,
                      ano: l.ano,
                      cota: paraCampo(l.cota),
                      limiteRemuneracao: paraCampo(l.limiteRemuneracao),
                      norma: l.norma ?? "",
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
