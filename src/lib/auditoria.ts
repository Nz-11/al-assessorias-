import "server-only";
import { Prisma, type AcaoAuditoria } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { enumAusenteNoBanco } from "@/lib/erros-db";

// Campos que nunca são gravados em claro no log.
const CAMPOS_SENSIVEIS = new Set(["senhaHash", "senha", "cpf", "rg", "cid", "pis"]);

function sanitizar(valor: unknown): Prisma.InputJsonValue | undefined {
  if (valor === undefined || valor === null) return undefined;
  return JSON.parse(
    JSON.stringify(valor, (chave, v) => (CAMPOS_SENSIVEIS.has(chave) && v ? "***" : v)),
  );
}

type Registro = {
  usuarioId?: string | null;
  empresaId?: string | null;
  entidade: string;
  entidadeId: string;
  acao: AcaoAuditoria;
  antes?: unknown;
  depois?: unknown;
};

type ClienteTx = Pick<typeof db, "auditLog">;

/** Grava uma entrada de auditoria. Aceita um cliente de transação para gravar junto com a alteração. */
export async function registrarAuditoria(r: Registro, tx: ClienteTx = db) {
  await tx.auditLog.create({
    data: {
      usuarioId: r.usuarioId ?? null,
      empresaId: r.empresaId ?? null,
      entidade: r.entidade,
      entidadeId: r.entidadeId,
      acao: r.acao,
      antes: sanitizar(r.antes),
      depois: sanitizar(r.depois),
    },
  });
}

type ClienteAuditoria = Pick<typeof db, "auditLog" | "$queryRaw">;
type OperacaoArquivo = "DOWNLOAD" | "ACESSO_NEGADO";

const MOTIVO_MIGRATION = "migration 20261125000000_auditoria_arquivos não aplicada no banco";
const MOTIVO_CLIENTE = "cliente Prisma em memória desatualizado; reinicie o servidor após prisma generate";

// Valores de AcaoAuditoria presentes no banco, por cliente (cache de 60 s).
const cacheAcoes = new WeakMap<object, { valores: Set<string>; ate: number }>();
const avisados = new Set<string>();

/** Valores de AcaoAuditoria que existem NO BANCO (lidos do catálogo pg_enum). */
async function acoesNoBanco(cliente: ClienteAuditoria): Promise<Set<string>> {
  const atual = cacheAcoes.get(cliente);
  if (atual && atual.ate > Date.now()) return atual.valores;
  const linhas = await cliente.$queryRaw<{ valor: string }[]>`
    select e.enumlabel::text as valor
      from pg_enum e
     where e.enumtypid = to_regtype('"AcaoAuditoria"')`;
  const valores = new Set(linhas.map((l) => l.valor));
  cacheAcoes.set(cliente, { valores, ate: Date.now() + 60_000 });
  return valores;
}

/** O cliente Prisma em memória é mais antigo que o schema e não conhece o valor de `acao`. */
function clienteSemOValor(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientValidationError && e.message.includes("argument `acao`");
}

/**
 * Auditoria de acesso a arquivos (download e tentativa negada).
 * Usa DOWNLOAD/ACESSO_NEGADO quando o banco já tem esses valores. Caso contrário (migration
 * 20261125000000_auditoria_arquivos pendente, ou cliente Prisma desatualizado), grava com acao
 * STATUS, a operação em `depois.operacao` e o motivo em `depois.motivo`, e avisa no log do servidor.
 * Qualquer outro erro, ou falha também no registro STATUS, é lançado: o chamador deve negar o acesso.
 */
export async function registrarAcessoArquivo(
  r: Omit<Registro, "acao" | "antes"> & { operacao: OperacaoArquivo },
  cliente: ClienteAuditoria = db,
) {
  const { operacao, ...base } = r;
  const depois = { operacao, ...(r.depois as Record<string, unknown> | undefined) };
  let motivo: string;
  try {
    if ((await acoesNoBanco(cliente)).has(operacao)) {
      await registrarAuditoria({ ...base, acao: operacao, depois }, cliente);
      return;
    }
    motivo = MOTIVO_MIGRATION;
  } catch (e) {
    if (enumAusenteNoBanco(e)) {
      // O catálogo dizia que o valor existia, mas o banco recusou: refaz a leitura na próxima vez.
      cacheAcoes.delete(cliente);
      motivo = MOTIVO_MIGRATION;
    } else if (clienteSemOValor(e)) {
      motivo = MOTIVO_CLIENTE;
    } else {
      throw e;
    }
  }
  if (!avisados.has(motivo)) {
    avisados.add(motivo);
    console.warn(`[auditoria] ${operacao} registrado como STATUS: ${motivo}`);
  }
  // Se este registro também falhar, o erro sobe e o chamador nega o acesso.
  await registrarAuditoria({ ...base, acao: "STATUS", depois: { ...depois, registradoComo: "STATUS", motivo } }, cliente);
}
