import type { Metadata } from "next";
import Link from "next/link";
import { CloudOff, Download, FileClock, FileText, FileWarning, FileX2, UserRoundX } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import type { TipoDocumento } from "@/generated/prisma/enums";
import { eEquipe, exigirPerfil } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo, whereEmpresa } from "@/lib/escopo";
import { db } from "@/lib/db";
import { formatarData, formatarDataHora, hoje, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { um, umDe } from "@/lib/params";
import {
  CATEGORIA_DO_TIPO_DOCUMENTO,
  CATEGORIAS_DOCUMENTO,
  formatarTamanho,
  pendenciasDoColaborador,
  ROTULO_CATEGORIA_DOCUMENTO,
  ROTULO_TIPO_DOCUMENTO,
  ROTULO_VALIDADE,
  situacaoValidade,
  TIPOS_DOCUMENTO,
  TOM_VALIDADE,
} from "@/lib/documentos";
import { statusStorage } from "@/lib/storage";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { BuscaUrl } from "@/components/busca-url";
import { Aviso, EstadoVazio } from "@/components/estado-vazio";
import { FiltroSelect } from "@/components/filtro-select";
import { Indicador } from "@/components/indicador";
import { Segmentos } from "@/components/segmentos";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditarDocumento, EnviarDocumento, ExcluirDocumento } from "./componentes";
import { PedirAssinatura } from "../assinaturas/componentes";

export const metadata: Metadata = { title: "Documentos" };

const ABAS = ["arquivo", "pendencias"] as const;
const VALIDADES = ["VENCIDO", "VENCENDO", "VALIDO", "SEM_VALIDADE", "ASSINATURA"] as const;

export default async function Pagina({ searchParams }: PageProps<"/documentos">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const sp = await searchParams;
  const escopo = await resolverEscopo(usuario, sp.empresa);
  const equipe = eEquipe(usuario);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;
  const aba = umDe(sp.aba, ABAS, "arquivo") || "arquivo";
  const categoria = umDe(sp.categoria, CATEGORIAS_DOCUMENTO);
  const tipo = umDe(sp.tipo, TIPOS_DOCUMENTO);
  const validade = umDe(sp.validade, VALIDADES);
  const busca = um(sp.busca).trim();
  const dataHoje = hoje();

  const [storage, colaboradores] = await Promise.all([
    statusStorage(),
    db.colaborador.findMany({
      where: { ...whereEmpresa(escopo), situacao: { not: "DESLIGADO" } },
      select: { id: true, nome: true, empresaId: true, empresa: { select: { nomeFantasia: true } } },
      orderBy: { nome: "asc" },
    }),
  ]);
  const colaboradorFiltro = colaboradores.some((c) => c.id === um(sp.colaborador)) ? um(sp.colaborador) : "";

  const where: Prisma.DocumentoWhereInput = { ...whereEmpresa(escopo) };
  const tiposFiltro: TipoDocumento[] = tipo ? [tipo] : categoria ? TIPOS_DOCUMENTO.filter((t) => CATEGORIA_DO_TIPO_DOCUMENTO[t] === categoria) : [];
  if (tiposFiltro.length) where.tipo = { in: tiposFiltro };
  if (colaboradorFiltro) where.colaboradorId = colaboradorFiltro;
  if (validade === "VENCIDO") where.validade = { lt: dataHoje };
  if (validade === "VENCENDO") where.validade = { gte: dataHoje, lte: somarDias(dataHoje, 30) };
  if (validade === "VALIDO") where.validade = { gt: somarDias(dataHoje, 30) };
  if (validade === "SEM_VALIDADE") where.validade = null;
  if (validade === "ASSINATURA") where.assinaturaPendente = true;
  if (busca) where.OR = [{ nome: { contains: busca, mode: "insensitive" } }, { colaborador: { nome: { contains: busca, mode: "insensitive" } } }];

  const [documentos, totalDocs, vencidos, vencendo, assinatura, docsParaPendencia] = await Promise.all([
    db.documento.findMany({
      where,
      orderBy: { criadoEm: "desc" },
      take: 200,
      include: { colaborador: { select: { id: true, nome: true } }, empresa: { select: { nomeFantasia: true, corAba: true } }, enviadoPor: { select: { nome: true } } },
    }),
    db.documento.count({ where: whereEmpresa(escopo) }),
    db.documento.count({ where: { ...whereEmpresa(escopo), validade: { lt: dataHoje } } }),
    db.documento.count({ where: { ...whereEmpresa(escopo), validade: { gte: dataHoje, lte: somarDias(dataHoje, 30) } } }),
    db.documento.count({ where: { ...whereEmpresa(escopo), assinaturaPendente: true } }),
    db.documento.findMany({
      where: { ...whereEmpresa(escopo), colaboradorId: { in: colaboradores.map((c) => c.id) } },
      select: { colaboradorId: true, tipo: true, validade: true, criadoEm: true },
    }),
  ]);

  const pendencias = colaboradores
    .map((c) => ({ c, itens: pendenciasDoColaborador(docsParaPendencia.filter((d) => d.colaboradorId === c.id), dataHoje) }))
    .filter((p) => p.itens.length > 0);
  const listaPendencias = colaboradorFiltro ? pendencias.filter((p) => p.c.id === colaboradorFiltro) : pendencias;

  const empresasEnvio = escopo.empresas.map((e) => ({ id: e.id, nome: e.nomeFantasia }));
  const colaboradoresEnvio = colaboradores.map((c) => ({ id: c.id, nome: c.nome, empresaId: c.empresaId }));
  const indisponivel = storage.ativo ? undefined : storage.motivo;
  const filtrosAtivos = !!(categoria || tipo || validade || busca || colaboradorFiltro);
  const link = (extras: Record<string, string | undefined>) =>
    comEmpresa("/documentos", selecionada, { aba: aba === "arquivo" ? undefined : aba, colaborador: colaboradorFiltro || undefined, categoria: categoria || undefined, tipo: tipo || undefined, validade: validade || undefined, busca: busca || undefined, ...extras });

  return (
    <>
      <CabecalhoPagina
        titulo="Documentos"
        descricao={nomeDoEscopo(escopo)}
        acoes={escopo.empresas.length > 0 && <EnviarDocumento key={selecionada ?? "-"} empresas={empresasEnvio} colaboradores={colaboradoresEnvio} empresaPadrao={escopo.empresaId} indisponivel={indisponivel} />}
      />

      {!storage.ativo && (
        <Aviso icone={CloudOff} titulo="Armazenamento de arquivos não configurado">
          {storage.motivo} O envio e o download de arquivos ficam desativados até a configuração. As pendências abaixo continuam sendo calculadas com os documentos já
          registrados.
        </Aviso>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Documentos arquivados" icone={FileText} valor={totalDocs} detalhe={assinatura ? `${assinatura} aguardando assinatura` : "Nenhum aguardando assinatura"} />
        <Indicador titulo="Vencidos" icone={FileX2} valor={vencidos} tom={vencidos ? "critico" : undefined} detalhe="Validade já passou" />
        <Indicador titulo="Vencem em 30 dias" icone={FileClock} valor={vencendo} tom={vencendo ? "atencao" : undefined} detalhe="Providencie a renovação" />
        <Indicador titulo="Colaboradores com pendência" icone={UserRoundX} valor={pendencias.length} tom={pendencias.length ? "atencao" : undefined} detalhe={`de ${colaboradores.length} ativos`} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmentos
          rotulo="Visão"
          ativo={aba}
          link={(v) => comEmpresa("/documentos", selecionada, { aba: v === "arquivo" ? undefined : v, colaborador: colaboradorFiltro || undefined })}
          opcoes={[
            { valor: "arquivo", rotulo: "Arquivo", contagem: totalDocs },
            { valor: "pendencias", rotulo: "Pendências", contagem: pendencias.length },
          ]}
        />
        {colaboradores.length > 0 && (
          <FiltroSelect
            parametro="colaborador"
            rotulo="Colaborador"
            rotuloTodos="Todos os colaboradores"
            className="w-64"
            opcoes={colaboradores.map((c) => ({ valor: c.id, rotulo: escopo.todas ? `${c.nome} · ${c.empresa.nomeFantasia}` : c.nome }))}
          />
        )}
      </div>

      {aba === "arquivo" && (
        <Card className="gap-0 py-0">
          <CardHeader className="flex flex-col gap-3 border-b py-4">
            <div className="flex flex-wrap items-center gap-2">
              <BuscaUrl placeholder="Nome do documento ou colaborador" rotulo="Buscar documento" />
              <FiltroSelect parametro="categoria" rotulo="Categoria" rotuloTodos="Todas as categorias" className="w-48" limpar={["tipo"]} opcoes={CATEGORIAS_DOCUMENTO.map((c) => ({ valor: c, rotulo: ROTULO_CATEGORIA_DOCUMENTO[c] }))} />
              <FiltroSelect
                parametro="tipo"
                rotulo="Tipo"
                rotuloTodos="Todos os tipos"
                className="w-48"
                opcoes={TIPOS_DOCUMENTO.filter((t) => !categoria || CATEGORIA_DO_TIPO_DOCUMENTO[t] === categoria).map((t) => ({ valor: t, rotulo: ROTULO_TIPO_DOCUMENTO[t] }))}
              />
            </div>
            <Segmentos
              rotulo="Validade"
              ativo={validade}
              link={(v) => link({ validade: v || undefined })}
              opcoes={[
                { valor: "", rotulo: "Todos" },
                { valor: "VENCIDO", rotulo: "Vencidos" },
                { valor: "VENCENDO", rotulo: "Vencem em 30 dias" },
                { valor: "VALIDO", rotulo: "Válidos" },
                { valor: "SEM_VALIDADE", rotulo: "Sem validade" },
                { valor: "ASSINATURA", rotulo: "Assinatura pendente" },
              ]}
            />
          </CardHeader>
          {documentos.length === 0 ? (
            <EstadoVazio
              icone={FileText}
              titulo={filtrosAtivos ? "Nenhum documento com esses filtros" : "Nenhum documento arquivado"}
              descricao={filtrosAtivos ? "Ajuste ou limpe os filtros." : storage.ativo ? "Envie o primeiro documento pelo botão acima." : "Os documentos aparecem aqui depois que o armazenamento for configurado e os arquivos forem enviados."}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Documento</TableHead>
                  <TableHead className="hidden md:table-cell">Dono</TableHead>
                  <TableHead>Validade</TableHead>
                  <TableHead className="hidden lg:table-cell">Envio</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {documentos.map((d) => {
                  const sv = situacaoValidade(d.validade, dataHoje);
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="pl-4">
                        <div className="font-medium">{d.nome}</div>
                        <div className="text-xs text-muted-foreground">
                          {ROTULO_TIPO_DOCUMENTO[d.tipo]} · {ROTULO_CATEGORIA_DOCUMENTO[CATEGORIA_DO_TIPO_DOCUMENTO[d.tipo]]} · {formatarTamanho(d.tamanhoBytes)}
                        </div>
                        {d.assinaturaPendente && <StatusBadge tom="atencao" className="mt-1">Assinatura pendente</StatusBadge>}
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {d.colaborador ? (
                          <Link href={comEmpresa(`/colaboradores/${d.colaborador.id}`, selecionada)} className="hover:underline">
                            {d.colaborador.nome}
                          </Link>
                        ) : (
                          "Empresa"
                        )}
                        {escopo.todas && <div className="text-xs text-muted-foreground">{d.empresa.nomeFantasia}</div>}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tom={TOM_VALIDADE[sv]}>{sv === "SEM_VALIDADE" ? ROTULO_VALIDADE[sv] : formatarData(d.validade)}</StatusBadge>
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                        {formatarDataHora(d.criadoEm)}
                        <br />
                        {d.enviadoPor.nome}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end">
                          {storage.ativo && (
                            <Button size="icon-sm" variant="ghost" asChild>
                              <a href={`/api/documentos/${d.id}`} target="_blank" rel="noopener" aria-label={`Baixar ${d.nome}`}>
                                <Download />
                              </a>
                            </Button>
                          )}
                          {equipe && storage.ativo && <PedirAssinatura documentoId={d.id} documento={d.nome} hojeIso={paraIso(dataHoje)} />}
                          {equipe && <EditarDocumento id={d.id} nome={d.nome} validade={paraIso(d.validade)} assinaturaPendente={d.assinaturaPendente} />}
                          {equipe && storage.ativo && <ExcluirDocumento id={d.id} nome={d.nome} />}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {aba === "pendencias" && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">Pendências por colaborador</CardTitle>
            <p className="text-xs text-muted-foreground">
              Documentos obrigatórios de todo vínculo ativo: RG e CPF, CTPS, comprovante de residência, contrato, ficha de registro e ASO. Conta como pendente o que não foi
              enviado ou cujo arquivo mais recente está vencido.
            </p>
          </CardHeader>
          {listaPendencias.length === 0 ? (
            <EstadoVazio icone={FileWarning} titulo={colaboradores.length === 0 ? "Nenhum colaborador ativo" : "Nenhuma pendência"} descricao={colaboradores.length ? "Todos os documentos obrigatórios estão em dia." : undefined} />
          ) : (
            <ul className="divide-y">
              {listaPendencias.map(({ c, itens }) => (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-48 flex-1">
                    <Link href={comEmpresa(`/colaboradores/${c.id}`, selecionada)} className="font-medium hover:underline">
                      {c.nome}
                    </Link>
                    {escopo.todas && <p className="text-xs text-muted-foreground">{c.empresa.nomeFantasia}</p>}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {itens.map((i) => (
                        <StatusBadge key={i.tipo} tom={i.motivo === "VENCIDO" ? "critico" : "atencao"}>
                          {ROTULO_TIPO_DOCUMENTO[i.tipo]}
                          {i.motivo === "VENCIDO" ? " vencido" : ""}
                        </StatusBadge>
                      ))}
                    </div>
                  </div>
                  <EnviarDocumento
                    empresas={empresasEnvio}
                    colaboradores={colaboradoresEnvio}
                    empresaPadrao={c.empresaId}
                    colaboradorPadrao={c.id}
                    indisponivel={indisponivel}
                    rotulo="Enviar"
                    variante="outline"
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
