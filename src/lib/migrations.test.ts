// Conferência estática das migrations (sem banco). A validação executando o SQL num Postgres local
// fica documentada em prisma/ESTADO-MIGRATIONS.md.
// Executar: npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const DIR = `${RAIZ}prisma/migrations`;
const NOVA = "20261209000000_dependente_historico_restrict";
const ROLLBACK = `${RAIZ}prisma/rollbacks/${NOVA}.down.sql`;
const FKS = ["Dependente_colaboradorId_fkey", "HistoricoColaborador_colaboradorId_fkey"] as const;

const pastas = () => readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const ler = (nome: string) => readFileSync(`${DIR}/${nome}/migration.sql`, "utf8");
/** Comandos SQL sem comentários, normalizados. */
const comandos = (sql: string) =>
  sql.replace(/--.*$/gm, "").split(";").map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);

const fk = (tabela: string, acao: "RESTRICT" | "CASCADE") =>
  `ALTER TABLE "${tabela}" DROP CONSTRAINT "${tabela}_colaboradorId_fkey", ADD CONSTRAINT "${tabela}_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE ${acao} ON UPDATE CASCADE`;

describe("migration 20261209000000_dependente_historico_restrict", () => {
  test("identificação válida, única e posterior a todas as anteriores", () => {
    const todas = pastas();
    for (const p of todas) assert.match(p, /^\d{14}_[a-z0-9_]+$/, p);
    const carimbos = todas.map((p) => p.slice(0, 14));
    assert.equal(new Set(carimbos).size, carimbos.length, "carimbos repetidos");
    const i = todas.indexOf(NOVA);
    assert.ok(i >= 0, "migration ausente");
    assert.ok(carimbos.slice(0, i).every((c) => c < NOVA.slice(0, 14)), "deve vir depois de todas as anteriores");
  });

  test("as constraints alteradas existem com esses nomes na init e não foram tocadas depois", () => {
    const init = ler("20261119000000_init");
    for (const nome of FKS) {
      const criacao = `ADD CONSTRAINT "${nome}" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE`;
      assert.ok(init.includes(criacao), nome);
      for (const p of pastas().filter((x) => x !== "20261119000000_init" && x !== NOVA)) {
        assert.ok(!ler(p).includes(nome), `${p} altera ${nome}`);
      }
    }
  });

  test("contém só a troca das duas FKs para RESTRICT, cada uma numa única instrução", () => {
    assert.deepEqual(comandos(ler(NOVA)), [fk("Dependente", "RESTRICT"), fk("HistoricoColaborador", "RESTRICT")]);
  });

  test("não apaga nem altera dados: só ALTER TABLE de constraint", () => {
    for (const c of comandos(ler(NOVA))) {
      assert.ok(c.startsWith("ALTER TABLE ") && c.includes(" DROP CONSTRAINT ") && c.includes(" ADD CONSTRAINT "), c);
      for (const proibido of ["DELETE FROM", "TRUNCATE", "DROP TABLE", "DROP COLUMN", "INSERT INTO", "SET DATA", "BEGIN", "COMMIT"]) {
        assert.ok(!c.toUpperCase().includes(proibido), proibido);
      }
    }
  });

  test("rollback fora de prisma/migrations restaura CASCADE nas mesmas constraints", () => {
    assert.ok(existsSync(ROLLBACK));
    assert.ok(!pastas().some((p) => p.includes("rollback")));
    assert.deepEqual(comandos(readFileSync(ROLLBACK, "utf8")), ["BEGIN", fk("Dependente", "CASCADE"), fk("HistoricoColaborador", "CASCADE"), "COMMIT"]);
  });

  test("schema.prisma coerente com a migration", () => {
    const schema = readFileSync(`${RAIZ}prisma/schema.prisma`, "utf8");
    for (const modelo of ["Dependente", "HistoricoColaborador"]) {
      const inicio = schema.indexOf(`model ${modelo} {`);
      const bloco = schema.slice(inicio, schema.indexOf("\n}", inicio));
      assert.ok(inicio >= 0, modelo);
      assert.ok(bloco.includes("Colaborador @relation(fields: [colaboradorId], references: [id], onDelete: Restrict)"), modelo);
    }
  });

  test("migrations antigas idênticas às do último commit", (t) => {
    let rastreadas: string[];
    try {
      rastreadas = execFileSync("git", ["ls-files", "prisma/migrations"], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      t.skip("git indisponível");
      return;
    }
    assert.ok(rastreadas.length >= 7, "migrations antigas deveriam estar no git");
    const alteradas = execFileSync("git", ["diff", "--name-only", "HEAD", "--", "prisma/migrations"], { cwd: RAIZ, encoding: "utf8" }).trim();
    assert.equal(alteradas, "", `migrations antigas alteradas: ${alteradas}`);
  });
});
