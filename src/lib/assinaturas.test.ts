import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { hashCurto, ipDaRequisicao } from "@/lib/assinaturas";
import { schemaAssinar, schemaPedirAssinatura } from "@/lib/validacao/assinaturas";
import { perfisDaRota } from "@/lib/perfis";

const cab = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });

describe("assinatura por aceite", () => {
  test("IP de origem é o primeiro do x-forwarded-for", () => {
    assert.equal(ipDaRequisicao(cab({ "x-forwarded-for": "200.1.2.3, 10.0.0.1" })), "200.1.2.3");
    assert.equal(ipDaRequisicao(cab({ "x-real-ip": "200.9.9.9" })), "200.9.9.9");
    assert.equal(ipDaRequisicao(cab({})), null);
  });

  test("assinar exige o aceite marcado e a senha", () => {
    assert.ok(schemaAssinar.safeParse({ id: "a1", concordo: true, senha: "x" }).success);
    assert.ok(!schemaAssinar.safeParse({ id: "a1", concordo: false, senha: "x" }).success);
    assert.ok(!schemaAssinar.safeParse({ id: "a1", concordo: true, senha: "" }).success);
  });

  test("pedido precisa de pelo menos um signatário", () => {
    assert.ok(!schemaPedirAssinatura.safeParse({ documentoId: "d", signatarioIds: [], prazo: "", mensagem: "" }).success);
    assert.ok(schemaPedirAssinatura.safeParse({ documentoId: "d", signatarioIds: ["u"], prazo: "2027-01-10", mensagem: "" }).success);
  });

  test("Assinaturas aparece para todos os perfis com login, inclusive colaborador", () => {
    assert.deepEqual(perfisDaRota("/assinaturas/x"), ["ADMIN", "ANALISTA", "CLIENTE", "COLABORADOR"]);
  });

  test("hash curto para exibição", () => assert.equal(hashCurto("a".repeat(64)), `${"a".repeat(12)}…${"a".repeat(6)}`));
});
