import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { db } from "@/lib/db";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { StatusBadge, type Tom } from "@/components/status-badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormUsuario } from "./form-usuario";

export const metadata: Metadata = { title: "Usuários" };

const TOM_PERFIL: Record<string, Tom> = { ADMIN: "info", ANALISTA: "neutro", CLIENTE: "neutro" };

export default async function Usuarios() {
  await exigirPerfil("ADMIN");

  const [usuarios, empresas] = await Promise.all([
    db.usuario.findMany({
      orderBy: [{ ativo: "desc" }, { nome: "asc" }],
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        ativo: true,
        empresas: { select: { empresa: { select: { id: true, nomeFantasia: true } } } },
      },
    }),
    db.empresa.findMany({ select: { id: true, nomeFantasia: true }, orderBy: { nomeFantasia: "asc" } }),
  ]);

  return (
    <>
      <CabecalhoPagina
        titulo="Usuários"
        descricao="Equipe da assessoria e acessos das empresas clientes."
        acoes={<FormUsuario empresas={empresas} />}
      />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Nome</TableHead>
              <TableHead>Perfil</TableHead>
              <TableHead className="hidden md:table-cell">Empresas</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {usuarios.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-4">
                  <div className="font-medium">{u.nome}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </TableCell>
                <TableCell>
                  <StatusBadge tom={TOM_PERFIL[u.perfil]}>{ROTULO_PERFIL[u.perfil]}</StatusBadge>
                </TableCell>
                <TableCell className="hidden max-w-xs truncate text-sm text-muted-foreground md:table-cell">
                  {u.perfil === "ADMIN" ? "Todas" : u.empresas.map((e) => e.empresa.nomeFantasia).join(", ") || "—"}
                </TableCell>
                <TableCell>
                  <StatusBadge tom={u.ativo ? "ok" : "critico"}>{u.ativo ? "Ativo" : "Inativo"}</StatusBadge>
                </TableCell>
                <TableCell>
                  <FormUsuario
                    empresas={empresas}
                    usuario={{
                      id: u.id,
                      nome: u.nome,
                      email: u.email,
                      perfil: u.perfil,
                      ativo: u.ativo,
                      empresaIds: u.empresas.map((e) => e.empresa.id),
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
