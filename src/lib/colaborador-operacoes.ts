import "server-only";
// Troca de empresa (correção de cadastro) e exclusão de colaborador.
// As regras ficam aqui, com as dependências (banco, Storage, auditoria, alertas) recebidas por
// parâmetro: as Server Actions ligam as reais e os testes ligam versões em memória.
import type { db } from "@/lib/db";
import type { registrarAuditoria } from "@/lib/auditoria";
import type { Resultado } from "@/lib/acao";
import type { UsuarioAtual } from "@/lib/sessao";
import type { Perfil } from "@/generated/prisma/enums";
import { proximaMatricula, travarColaborador as travarLinha, vinculoAtivoDoCpf } from "@/lib/colaborador-servidor";
import { chaveDocumentoNaEmpresa, chavePertenceAEmpresa, pastaColaborador } from "@/lib/storage";
import { hoje } from "@/lib/datas";
import { mascararCpf } from "@/lib/validacao/documentos";

/** Somente o administrador troca a empresa de um cadastro ou exclui um colaborador. */
export const PERFIS_GESTAO_COLABORADOR: Perfil[] = ["ADMIN"];

export type ClienteTx = Pick<
  typeof db,
  | "colaborador"
  | "empresa"
  | "dependente"
  | "historicoColaborador"
  | "periodoAquisitivo"
  | "ferias"
  | "afastamento"
  | "rescisao"
  | "apuracaoPonto"
  | "documento"
  | "admissao"
  | "alerta"
  | "auditLog"
  | "$queryRaw"
>;

export type DepsColaborador = {
  /** Cliente para leituras fora da transação (pré-verificação). */
  db: ClienteTx;
  transacao: <T>(fn: (tx: ClienteTx) => Promise<T>) => Promise<T>;
  auditar: (r: Parameters<typeof registrarAuditoria>[0], tx: ClienteTx) => Promise<void>;
  sincronizarAlertas: (empresaId: string) => Promise<void>;
  acesso: (usuario: UsuarioAtual, empresaId: string) => Promise<boolean>;
  /** Confere a senha de login do usuário (confirmação de operações irreversíveis). */
  conferirSenha: (usuarioId: string, senha: string) => Promise<boolean>;
  storage: {
    status: () => Promise<{ ativo: true } | { ativo: false; motivo: string }>;
    copiar: (origem: string, destino: string) => Promise<void>;
    conferir: (chave: string) => Promise<{ tamanho: number; sha256: string }>;
    /** Compensação: apaga uma cópia feita por esta operação. */
    removerCopia: (chave: string) => Promise<void>;
    /** Apaga o original já movido; false = não conseguiu (vira pendência). */
    removerOriginal: (chave: string) => Promise<boolean>;
    listar: (pasta: string) => Promise<string[]>;
  };
};

export type Bloqueio = { codigo: string; mensagem: string };

/** Erro interno que interrompe a transação com uma mensagem para o usuário. */
class Bloqueado extends Error {
  bloqueios: Bloqueio[];
  constructor(bloqueios: Bloqueio[]) {
    super(bloqueios.map((b) => b.mensagem).join(" "));
    this.bloqueios = bloqueios;
  }
}

const NAO_ENCONTRADO = { ok: false as const, erro: "Colaborador não encontrado." };
const SEM_PERMISSAO = { ok: false as const, erro: "Você não tem permissão para esta ação." };

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`;
}

function erroBloqueio(titulo: string, bloqueios: Bloqueio[]) {
  return { ok: false as const, erro: `${titulo} ${bloqueios.map((b) => b.mensagem).join(" ")}` };
}

/**
 * Trava a linha do colaborador (FOR UPDATE) até o fim da transação. Conflita com a trava que os
 * outros módulos pegam antes de gravar registros ligados (FOR SHARE / FOR NO KEY UPDATE, ver
 * colaborador-servidor) e com as inserções de filhos (FOR KEY SHARE da FK): quem já estava gravando
 * termina antes, e a reverificação seguinte vê o que foi gravado; quem chegar depois espera o commit
 * e então encontra a empresa nova (ou o colaborador excluído) e desiste.
 */
async function travarColaborador(tx: ClienteTx, id: string) {
  await travarLinha(tx, id, "exclusivo");
}

function unicoViolado(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === "P2002";
}

/** Movimentações trabalhistas que impedem tanto a troca de empresa quanto a exclusão. */
async function movimentacoes(tx: ClienteTx, colaboradorId: string): Promise<Bloqueio[]> {
  const where = { colaboradorId };
  const ferias = await tx.ferias.count({ where });
  const afastamentos = await tx.afastamento.count({ where });
  const rescisoes = await tx.rescisao.count({ where });
  const apuracoes = await tx.apuracaoPonto.count({ where });
  const b: Bloqueio[] = [];
  if (ferias) b.push({ codigo: "FERIAS", mensagem: `Há ${plural(ferias, "registro de férias", "registros de férias")}.` });
  if (afastamentos) b.push({ codigo: "AFASTAMENTOS", mensagem: `Há ${plural(afastamentos, "afastamento", "afastamentos")}.` });
  if (rescisoes) b.push({ codigo: "RESCISAO", mensagem: `Há ${plural(rescisoes, "rescisão", "rescisões")}.` });
  if (apuracoes) b.push({ codigo: "PONTO", mensagem: `Há ${plural(apuracoes, "apuração de ponto", "apurações de ponto")}.` });
  return b;
}

// ───────────────────────── Troca de empresa ─────────────────────────

type DocumentoMovel = { id: string; storageKey: string; tamanhoBytes: number };

type AnaliseTransferencia = {
  colaborador: { id: string; nome: string; empresaId: string; matricula: string | null; cpf: string; situacao: string };
  destino: { id: string; nomeFantasia: string; ativa: boolean } | null;
  origemNome: string;
  bloqueios: Bloqueio[];
  matriculaNova: string | null;
  documentos: (DocumentoMovel & { novaChave: string })[];
  admissaoId: string | null;
  alertas: number;
};

async function analisarTransferencia(tx: ClienteTx, colaboradorId: string, destinoId: string): Promise<AnaliseTransferencia | null> {
  const c = await tx.colaborador.findUnique({
    where: { id: colaboradorId },
    select: { id: true, nome: true, empresaId: true, matricula: true, cpf: true, situacao: true, empresa: { select: { nomeFantasia: true } } },
  });
  if (!c) return null;
  const { empresa, ...colaborador } = c;
  const destino = await tx.empresa.findUnique({ where: { id: destinoId }, select: { id: true, nomeFantasia: true, ativa: true } });

  const bloqueios: Bloqueio[] = [];
  if (destinoId === c.empresaId) bloqueios.push({ codigo: "MESMA_EMPRESA", mensagem: "O colaborador já está nesta empresa." });
  if (!destino) bloqueios.push({ codigo: "DESTINO_INEXISTENTE", mensagem: "Empresa de destino não encontrada." });
  else if (!destino.ativa) bloqueios.push({ codigo: "DESTINO_INATIVO", mensagem: "A empresa de destino está inativa." });
  if (c.situacao === "DESLIGADO") {
    bloqueios.push({ codigo: "DESLIGADO", mensagem: "Vínculo encerrado não pode trocar de empresa." });
  }
  bloqueios.push(...(await movimentacoes(tx, c.id)));

  let matriculaNova: string | null = null;
  if (destino && destinoId !== c.empresaId) {
    const conflito = await vinculoAtivoDoCpf(tx, destinoId, c.cpf, c.id);
    if (conflito) {
      bloqueios.push({ codigo: "CPF_DESTINO", mensagem: `O CPF já tem vínculo ativo na empresa de destino (${conflito.nome}${conflito.matricula ? `, mat. ${conflito.matricula}` : ""}).` });
    }
    if (c.matricula) {
      const repetida = await tx.colaborador.findFirst({ where: { empresaId: destinoId, matricula: c.matricula, NOT: { id: c.id } }, select: { id: true } });
      if (repetida) matriculaNova = await proximaMatricula(tx, destinoId);
    }
  }

  const docs = await tx.documento.findMany({
    where: { colaboradorId: c.id },
    select: { id: true, storageKey: true, tamanhoBytes: true, empresaId: true, solicitacaoId: true },
    orderBy: { id: "asc" },
  });
  const documentos: AnaliseTransferencia["documentos"] = [];
  let anexos = 0;
  let foraDoPadrao = 0;
  for (const d of docs) {
    if (d.solicitacaoId) anexos++;
    let novaChave: string | null = null;
    if (d.empresaId === c.empresaId && chavePertenceAEmpresa(d.storageKey, c.empresaId)) {
      try {
        novaChave = chaveDocumentoNaEmpresa(d.storageKey, destinoId, c.id);
      } catch {
        novaChave = null;
      }
    }
    if (!novaChave) foraDoPadrao++;
    else documentos.push({ id: d.id, storageKey: d.storageKey, tamanhoBytes: d.tamanhoBytes, novaChave });
  }
  if (anexos) {
    bloqueios.push({ codigo: "DOCUMENTO_SOLICITACAO", mensagem: `${plural(anexos, "documento está anexado", "documentos estão anexados")} a solicitações da empresa atual.` });
  }
  if (foraDoPadrao) {
    bloqueios.push({ codigo: "DOCUMENTO_CHAVE", mensagem: `${plural(foraDoPadrao, "documento tem", "documentos têm")} arquivo fora da pasta da empresa atual; revise antes de trocar.` });
  }

  const admissao = await tx.admissao.findFirst({ where: { colaboradorId: c.id }, select: { id: true } });
  const alertas = await tx.alerta.count({ where: { colaboradorId: c.id } });

  return {
    colaborador,
    destino,
    origemNome: empresa.nomeFantasia,
    bloqueios,
    matriculaNova,
    documentos,
    admissaoId: admissao?.id ?? null,
    alertas,
  };
}

export type PreviaTransferencia = {
  bloqueios: Bloqueio[];
  matriculaAtual: string | null;
  matriculaNova: string | null;
  documentos: number;
  alertas: number;
  admissao: boolean;
};

export async function previaTransferencia(
  deps: DepsColaborador,
  entrada: { colaboradorId: string; empresaDestinoId: string },
  usuario: UsuarioAtual,
): Promise<Resultado<PreviaTransferencia>> {
  if (!PERFIS_GESTAO_COLABORADOR.includes(usuario.perfil)) return SEM_PERMISSAO;
  const a = await analisarTransferencia(deps.db, entrada.colaboradorId, entrada.empresaDestinoId);
  if (!a || !(await deps.acesso(usuario, a.colaborador.empresaId))) return NAO_ENCONTRADO;
  const bloqueios = [...a.bloqueios];
  if (!(await deps.acesso(usuario, entrada.empresaDestinoId))) bloqueios.unshift({ codigo: "DESTINO_SEM_ACESSO", mensagem: "Empresa de destino fora do seu acesso." });
  return {
    ok: true,
    dados: {
      bloqueios,
      matriculaAtual: a.colaborador.matricula,
      matriculaNova: a.matriculaNova,
      documentos: a.documentos.length,
      alertas: a.alertas,
      admissao: !!a.admissaoId,
    },
  };
}

export async function transferirColaborador(
  deps: DepsColaborador,
  entrada: { colaboradorId: string; empresaDestinoId: string; motivo: string },
  usuario: UsuarioAtual,
): Promise<Resultado<{ id: string; empresaId: string }>> {
  if (!PERFIS_GESTAO_COLABORADOR.includes(usuario.perfil)) return SEM_PERMISSAO;
  const { colaboradorId, empresaDestinoId } = entrada;
  const motivo = entrada.motivo.trim();

  const pre = await analisarTransferencia(deps.db, colaboradorId, empresaDestinoId);
  if (!pre || !(await deps.acesso(usuario, pre.colaborador.empresaId))) return NAO_ENCONTRADO;
  if (!(await deps.acesso(usuario, empresaDestinoId))) return { ok: false, erro: "Empresa de destino fora do seu acesso." };
  if (pre.bloqueios.length) return erroBloqueio("Troca de empresa bloqueada.", pre.bloqueios);
  const origemId = pre.colaborador.empresaId;

  // 1) Copia e confere os arquivos ANTES de mexer nos registros.
  const copiados: string[] = [];
  const desfazerCopias = async () => {
    for (const k of copiados) await deps.storage.removerCopia(k);
  };
  const conferidos = new Map<string, string>(); // id do documento → sha256 conferido
  if (pre.documentos.length) {
    const st = await deps.storage.status();
    if (!st.ativo) return { ok: false, erro: `Troca de empresa bloqueada: o colaborador tem documentos e o Storage está indisponível (${st.motivo})` };
    for (const d of pre.documentos) {
      try {
        const original = await deps.storage.conferir(d.storageKey);
        if (original.tamanho !== d.tamanhoBytes) {
          await desfazerCopias();
          return { ok: false, erro: "Troca de empresa bloqueada: um arquivo no Storage não confere com o registro do documento. Nada foi alterado." };
        }
        await deps.storage.copiar(d.storageKey, d.novaChave);
        copiados.push(d.novaChave);
        const copia = await deps.storage.conferir(d.novaChave);
        if (copia.tamanho !== original.tamanho || copia.sha256 !== original.sha256) throw new Error("cópia divergente");
        conferidos.set(d.id, copia.sha256);
      } catch (e) {
        console.error("[colaborador] troca de empresa: cópia de documento", d.id, e instanceof Error ? e.message : e);
        await desfazerCopias();
        return { ok: false, erro: "Não foi possível copiar e conferir os documentos no Storage. Nada foi alterado." };
      }
    }
  }

  // 2) Atualiza os registros numa transação, repetindo as verificações com a linha travada.
  let matriculaFinal: string | null;
  try {
    matriculaFinal = await deps.transacao(async (tx) => {
      await travarColaborador(tx, colaboradorId);
      const a = await analisarTransferencia(tx, colaboradorId, empresaDestinoId);
      if (!a || a.colaborador.empresaId !== origemId) throw new Bloqueado([{ codigo: "ALTERADO", mensagem: "O cadastro mudou durante a operação." }]);
      if (a.bloqueios.length) throw new Bloqueado(a.bloqueios);
      const mesmosDocumentos =
        a.documentos.length === pre.documentos.length &&
        a.documentos.every((d, i) => d.id === pre.documentos[i].id && d.storageKey === pre.documentos[i].storageKey);
      if (!mesmosDocumentos) throw new Bloqueado([{ codigo: "DOCUMENTOS_ALTERADOS", mensagem: "Os documentos do colaborador mudaram durante a operação. Tente novamente." }]);

      const matricula = a.matriculaNova ?? a.colaborador.matricula;
      await tx.colaborador.update({ where: { id: colaboradorId }, data: { empresaId: empresaDestinoId, matricula } });
      for (const d of a.documentos) {
        await tx.documento.update({ where: { id: d.id }, data: { empresaId: empresaDestinoId, storageKey: d.novaChave } });
      }
      if (a.admissaoId) await tx.admissao.update({ where: { id: a.admissaoId }, data: { empresaId: empresaDestinoId } });
      // Alertas: a chave é única no banco e inclui o id do colaborador; se ficassem na origem, a
      // empresa de destino nunca os geraria de novo. Como é correção de cadastro, todos acompanham.
      const alertas = await tx.alerta.updateMany({ where: { colaboradorId }, data: { empresaId: empresaDestinoId } });

      const descricao = `Cadastro transferido de ${a.origemNome} para ${a.destino!.nomeFantasia} (correção de empresa). Motivo: ${motivo}`;
      await tx.historicoColaborador.create({ data: { colaboradorId, data: hoje(), tipo: "TRANSFERENCIA_EMPRESA", descricao, usuarioId: usuario.id } });

      const registro = {
        operacao: "TRANSFERENCIA_EMPRESA",
        motivo,
        empresaOrigemId: origemId,
        empresaOrigem: a.origemNome,
        empresaDestinoId,
        empresaDestino: a.destino!.nomeFantasia,
        matriculaAntes: a.colaborador.matricula,
        matriculaDepois: matricula,
        documentosMovidos: a.documentos.map((d) => d.id),
        admissaoId: a.admissaoId,
        alertasMovidos: alertas.count,
      };
      // Uma entrada em cada empresa, para aparecer na auditoria das duas.
      for (const empresaId of [origemId, empresaDestinoId]) {
        await deps.auditar(
          { usuarioId: usuario.id, empresaId, entidade: "Colaborador", entidadeId: colaboradorId, acao: "ATUALIZAR", antes: { empresaId: origemId, matricula: a.colaborador.matricula }, depois: registro },
          tx,
        );
      }
      return matricula;
    });
  } catch (e) {
    await desfazerCopias();
    if (e instanceof Bloqueado) return erroBloqueio("Troca de empresa bloqueada.", e.bloqueios);
    // Índice único de vínculo ativo por CPF/empresa: outra admissão no destino ganhou a corrida.
    if (unicoViolado(e)) return { ok: false, erro: "Troca de empresa bloqueada. O CPF passou a ter vínculo ativo na empresa de destino. Nada foi alterado." };
    throw e;
  }

  // 3) Depois do commit: confere de novo a cópia e só então remove o original.
  let pendencias = 0;
  for (const d of pre.documentos) {
    let motivoPendencia: string | null = null;
    try {
      const copia = await deps.storage.conferir(d.novaChave);
      if (copia.sha256 !== conferidos.get(d.id)) motivoPendencia = "cópia não conferiu após a gravação; original mantido";
    } catch {
      motivoPendencia = "cópia não pôde ser lida após a gravação; original mantido";
    }
    if (!motivoPendencia && !(await deps.storage.removerOriginal(d.storageKey))) motivoPendencia = "falha ao remover o arquivo original";
    if (motivoPendencia) {
      pendencias++;
      console.error("[colaborador] pendência de remoção de arquivo", d.id, motivoPendencia);
      try {
        await deps.auditar(
          { usuarioId: usuario.id, empresaId: origemId, entidade: "Documento", entidadeId: d.id, acao: "STATUS", depois: { operacao: "REMOCAO_ARQUIVO_PENDENTE", chaveOriginal: d.storageKey, chaveAtual: d.novaChave, motivo: motivoPendencia } },
          deps.db,
        );
      } catch (e) {
        console.error("[colaborador] não foi possível registrar a pendência", d.id, e);
      }
    }
  }

  await deps.sincronizarAlertas(origemId);
  await deps.sincronizarAlertas(empresaDestinoId);

  const partes = [`Cadastro transferido para ${pre.destino!.nomeFantasia}.`];
  if (matriculaFinal !== pre.colaborador.matricula) partes.push(`Matrícula ${pre.colaborador.matricula} já existia no destino; nova matrícula: ${matriculaFinal}.`);
  if (pre.documentos.length) partes.push(`${plural(pre.documentos.length, "documento movido", "documentos movidos")}.`);
  if (pendencias) partes.push(`${plural(pendencias, "arquivo antigo não pôde ser removido", "arquivos antigos não puderam ser removidos")} (registrado na auditoria).`);
  return { ok: true, dados: { id: colaboradorId, empresaId: empresaDestinoId }, mensagem: partes.join(" ") };
}

// ───────────────────────── Exclusão ─────────────────────────

/** Tipos de histórico que não são movimentação trabalhista (registro inicial e ajustes de cadastro). */
const HISTORICO_DE_CADASTRO = new Set(["ADMISSAO", "CADASTRO", "TRANSFERENCIA_EMPRESA"]);

async function analisarExclusao(tx: ClienteTx, colaboradorId: string) {
  const c = await tx.colaborador.findUnique({ where: { id: colaboradorId } });
  if (!c) return null;
  const bloqueios: Bloqueio[] = [];
  if (c.situacao === "DESLIGADO") bloqueios.push({ codigo: "DESLIGADO", mensagem: "Vínculo encerrado (desligado) é histórico trabalhista e não pode ser excluído." });

  const documentos = await tx.documento.count({ where: { colaboradorId } });
  if (documentos) bloqueios.push({ codigo: "DOCUMENTOS", mensagem: `Há ${plural(documentos, "documento", "documentos")} no arquivo digital.` });
  const admissao = await tx.admissao.findFirst({ where: { colaboradorId }, select: { id: true } });
  if (admissao) bloqueios.push({ codigo: "ADMISSAO", mensagem: "O cadastro está vinculado a um processo de admissão." });
  bloqueios.push(...(await movimentacoes(tx, colaboradorId)));

  const tratados = await tx.alerta.count({ where: { colaboradorId, status: { not: "PENDENTE" } } });
  if (tratados) bloqueios.push({ codigo: "ALERTAS_TRATADOS", mensagem: `Há ${plural(tratados, "alerta já tratado", "alertas já tratados")} (concluído ou ignorado).` });

  const historico = await tx.historicoColaborador.findMany({ where: { colaboradorId }, select: { id: true, tipo: true, data: true }, orderBy: { data: "asc" } });
  const movimentos = historico.filter((h) => !HISTORICO_DE_CADASTRO.has(h.tipo));
  const admissoes = historico.filter((h) => h.tipo === "ADMISSAO").length;
  if (movimentos.length || admissoes > 1) {
    bloqueios.push({ codigo: "HISTORICO", mensagem: `O histórico tem ${plural(movimentos.length || admissoes, "movimentação", "movimentações")} além do registro inicial (alteração de salário, cargo, jornada, situação etc.).` });
  }

  const dependentes = await tx.dependente.findMany({ where: { colaboradorId }, select: { id: true, parentesco: true } });
  const periodos = await tx.periodoAquisitivo.findMany({ where: { colaboradorId }, select: { id: true, inicio: true, fim: true } });
  const alertasPendentes = await tx.alerta.findMany({ where: { colaboradorId, status: "PENDENTE" }, select: { id: true, tipo: true, chave: true } });
  return { colaborador: c, bloqueios, dependentes, historico, periodos, alertasPendentes };
}

async function verificarArquivosOrfaos(deps: DepsColaborador, empresaId: string, colaboradorId: string): Promise<Bloqueio[]> {
  const st = await deps.storage.status();
  if (!st.ativo) return [{ codigo: "STORAGE_INDISPONIVEL", mensagem: `Não foi possível verificar os arquivos no Storage (${st.motivo})` }];
  try {
    const arquivos = await deps.storage.listar(pastaColaborador(empresaId, colaboradorId));
    if (arquivos.length) return [{ codigo: "ARQUIVOS_STORAGE", mensagem: `Há ${plural(arquivos.length, "arquivo", "arquivos")} do colaborador no Storage sem registro de documento; revise antes de excluir.` }];
    return [];
  } catch {
    return [{ codigo: "STORAGE_INDISPONIVEL", mensagem: "Não foi possível verificar os arquivos no Storage." }];
  }
}

export type PreviaExclusao = {
  bloqueios: Bloqueio[];
  removidos: { dependentes: number; historico: number; periodos: number; alertas: number };
};

export async function previaExclusao(deps: DepsColaborador, colaboradorId: string, usuario: UsuarioAtual): Promise<Resultado<PreviaExclusao>> {
  if (!PERFIS_GESTAO_COLABORADOR.includes(usuario.perfil)) return SEM_PERMISSAO;
  const a = await analisarExclusao(deps.db, colaboradorId);
  if (!a || !(await deps.acesso(usuario, a.colaborador.empresaId))) return NAO_ENCONTRADO;
  const bloqueios = [...a.bloqueios, ...(await verificarArquivosOrfaos(deps, a.colaborador.empresaId, colaboradorId))];
  return {
    ok: true,
    dados: {
      bloqueios,
      removidos: { dependentes: a.dependentes.length, historico: a.historico.length, periodos: a.periodos.length, alertas: a.alertasPendentes.length },
    },
  };
}

export async function excluirColaborador(
  deps: DepsColaborador,
  entrada: { colaboradorId: string; senha: string },
  usuario: UsuarioAtual,
): Promise<Resultado<{ empresaId: string }>> {
  if (!PERFIS_GESTAO_COLABORADOR.includes(usuario.perfil)) return SEM_PERMISSAO;
  const { colaboradorId } = entrada;
  const pre = await analisarExclusao(deps.db, colaboradorId);
  if (!pre || !(await deps.acesso(usuario, pre.colaborador.empresaId))) return NAO_ENCONTRADO;
  if (!entrada.senha || !(await deps.conferirSenha(usuario.id, entrada.senha))) {
    const msg = "Senha incorreta.";
    return { ok: false, erro: msg, campos: { senha: [msg] } };
  }
  const empresaId = pre.colaborador.empresaId;
  const bloqueios = [...pre.bloqueios, ...(await verificarArquivosOrfaos(deps, empresaId, colaboradorId))];
  if (bloqueios.length) return erroBloqueio("Exclusão bloqueada.", bloqueios);

  try {
    await deps.transacao(async (tx) => {
      await travarColaborador(tx, colaboradorId);
      const a = await analisarExclusao(tx, colaboradorId);
      if (!a || a.colaborador.empresaId !== empresaId) throw new Bloqueado([{ codigo: "ALTERADO", mensagem: "O cadastro mudou durante a operação." }]);
      if (a.bloqueios.length) throw new Bloqueado(a.bloqueios);
      const c = a.colaborador;

      // Exclusões explícitas e restritas aos ids conferidos (nada depende da cascata do banco).
      const alertas = await tx.alerta.deleteMany({ where: { id: { in: a.alertasPendentes.map((x) => x.id) }, colaboradorId, status: "PENDENTE" } });
      const periodos = await tx.periodoAquisitivo.deleteMany({ where: { id: { in: a.periodos.map((x) => x.id) }, colaboradorId, ferias: { none: {} } } });
      const dependentes = await tx.dependente.deleteMany({ where: { id: { in: a.dependentes.map((x) => x.id) }, colaboradorId } });
      const historico = await tx.historicoColaborador.deleteMany({ where: { id: { in: a.historico.map((x) => x.id) }, colaboradorId } });
      if (
        alertas.count !== a.alertasPendentes.length ||
        periodos.count !== a.periodos.length ||
        dependentes.count !== a.dependentes.length ||
        historico.count !== a.historico.length
      ) {
        throw new Bloqueado([{ codigo: "ALTERADO", mensagem: "Os registros do colaborador mudaram durante a operação. Tente novamente." }]);
      }
      await tx.colaborador.delete({ where: { id: colaboradorId } });

      // Retrato mínimo para a auditoria: identifica o cadastro sem guardar dados pessoais em claro.
      await deps.auditar(
        {
          usuarioId: usuario.id,
          empresaId,
          entidade: "Colaborador",
          entidadeId: colaboradorId,
          acao: "EXCLUIR",
          antes: {
            nome: c.nome,
            cpfMascarado: mascararCpf(c.cpf),
            matricula: c.matricula,
            cargo: c.cargo,
            situacao: c.situacao,
            dataAdmissao: c.dataAdmissao,
            criadoEm: c.criadoEm,
            dependentes: a.dependentes.map((d) => ({ id: d.id, parentesco: d.parentesco })),
            historico: a.historico.map((h) => ({ id: h.id, tipo: h.tipo, data: h.data })),
            periodosAquisitivos: a.periodos.map((p) => ({ id: p.id, inicio: p.inicio, fim: p.fim })),
            alertasPendentes: a.alertasPendentes.map((x) => ({ id: x.id, tipo: x.tipo })),
          },
          depois: { operacao: "EXCLUSAO_CADASTRO_SEM_MOVIMENTACAO" },
        },
        tx,
      );
    });
  } catch (e) {
    if (e instanceof Bloqueado) return erroBloqueio("Exclusão bloqueada.", e.bloqueios);
    throw e;
  }

  await deps.sincronizarAlertas(empresaId);
  return { ok: true, dados: { empresaId }, mensagem: `Cadastro de ${pre.colaborador.nome} excluído.` };
}
