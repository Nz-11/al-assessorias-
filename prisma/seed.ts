// Seed de produção (idempotente).
// - Feriados nacionais e estaduais do ano corrente e do próximo (configuração real).
// - Administrador inicial, criado SOMENTE se ainda não existir nenhum ADMIN ativo no banco.
//   Para isso defina no .env.local: SEED_ADMIN_NOME, SEED_ADMIN_EMAIL e SEED_ADMIN_PASSWORD.
// Não cria empresas, colaboradores nem qualquer outro dado de exemplo.
import { config } from "dotenv";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { feriadosNacionais, FERIADOS_ESTADUAIS } from "../src/lib/feriados";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

const utc = (a: number, m: number, d: number) => new Date(Date.UTC(a, m - 1, d));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const HOJE = (() => {
  const agora = new Date();
  return utc(agora.getUTCFullYear(), agora.getUTCMonth() + 1, agora.getUTCDate());
})();

async function semearAdmin(): Promise<string> {
  const existente = await db.usuario.count({ where: { perfil: "ADMIN", ativo: true } });
  if (existente > 0) return "já existe administrador ativo — nada a fazer";

  const nome = process.env.SEED_ADMIN_NOME?.trim();
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const senha = process.env.SEED_ADMIN_PASSWORD;
  if (!nome || !email || !senha || senha.length < 8) {
    throw new Error(
      "Nenhum ADMIN no banco. Defina SEED_ADMIN_NOME, SEED_ADMIN_EMAIL e SEED_ADMIN_PASSWORD (mín. 8 caracteres) no .env.local.",
    );
  }
  await db.usuario.create({ data: { nome, email, perfil: "ADMIN", senhaHash: await bcrypt.hash(senha, 12) } });
  return `administrador ${email} criado`;
}

async function semearFeriados() {
  const anos = [HOJE.getUTCFullYear(), HOJE.getUTCFullYear() + 1];
  const desejados = anos.flatMap((ano) => [
    ...feriadosNacionais(ano).map((f) => ({ ...f, uf: null as string | null })),
    ...FERIADOS_ESTADUAIS.map((f) => ({ data: utc(ano, f.mes, f.dia), nome: f.nome, uf: f.uf as string | null })),
  ]);

  // NULL não colide em índice único no Postgres: deduplicamos na aplicação.
  const atuais = await db.feriado.findMany({ where: { data: { gte: utc(anos[0], 1, 1), lte: utc(anos[1], 12, 31) } } });
  const chave = (d: Date, uf: string | null) => `${iso(d)}|${uf ?? ""}`;
  const ja = new Set(atuais.map((f) => chave(f.data, f.uf)));
  const novos = desejados.filter((f) => !ja.has(chave(f.data, f.uf)));
  if (novos.length) await db.feriado.createMany({ data: novos });
  return novos.length;
}

async function main() {
  const admin = await semearAdmin();
  const feriados = await semearFeriados();
  console.log(`Seed concluído: ${admin}; ${feriados} feriados novos.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
