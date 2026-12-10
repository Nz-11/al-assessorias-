import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { gerarParcelas, situacaoParcela, somarMesesIso } from "@/lib/contas-pagar";
import { schemaNotaFornecedor } from "@/lib/validacao/contas-pagar";

describe("parcelas de nota de fornecedor", () => {
  test("divide em centavos e põe a sobra na primeira parcela", () => {
    const p = gerarParcelas(100_00, 3, "2027-01-10");
    assert.deepEqual(p.map((x) => x.centavos), [33_34, 33_33, 33_33]);
    assert.equal(p.reduce((s, x) => s + x.centavos, 0), 100_00);
    assert.deepEqual(p.map((x) => x.vencimento), ["2027-01-10", "2027-02-10", "2027-03-10"]);
  });

  test("vencimento no fim do mês respeita meses curtos e virada de ano", () => {
    assert.deepEqual(gerarParcelas(400, 4, "2026-11-30").map((x) => x.vencimento), ["2026-11-30", "2026-12-30", "2027-01-30", "2027-02-28"]);
    assert.equal(somarMesesIso("2028-01-31", 1), "2028-02-29");
  });

  test("entradas inválidas não geram parcelas", () => {
    assert.deepEqual(gerarParcelas(0, 3, "2027-01-10"), []);
    assert.deepEqual(gerarParcelas(1000, 0, "2027-01-10"), []);
  });

  test("situação vem do lançamento e do vencimento", () => {
    const hoje = new Date("2027-01-15T00:00:00Z");
    assert.equal(situacaoParcela("PAGO", new Date("2027-01-01T00:00:00Z"), hoje), "PAGA");
    assert.equal(situacaoParcela("CANCELADO", new Date("2027-02-01T00:00:00Z"), hoje), "CANCELADA");
    assert.equal(situacaoParcela("PENDENTE", new Date("2027-01-14T00:00:00Z"), hoje), "VENCIDA");
    assert.equal(situacaoParcela("PENDENTE", hoje, hoje), "A_VENCER");
  });
});

describe("validação da nota", () => {
  const base = {
    empresaId: "emp", fornecedor: "Papelaria Central", numero: "1234", valorTotal: "100,00", condicao: "PARCELADO" as const,
    formaPagamento: "BOLETO" as const, parcelas: [{ vencimento: "2027-01-10", valor: "50,00" }, { vencimento: "2027-02-10", valor: "50,00" }], observacao: "",
  };
  const campos = (r: ReturnType<typeof schemaNotaFornecedor.safeParse>) => (r.success ? [] : r.error.issues.map((i) => i.path.join(".")));

  test("aceita parcelado com soma igual ao total", () => assert.ok(schemaNotaFornecedor.safeParse(base).success));
  test("soma diferente do total é recusada", () => {
    assert.deepEqual(campos(schemaNotaFornecedor.safeParse({ ...base, valorTotal: "100,01" })), ["parcelas"]);
  });
  test("à vista tem um vencimento; parcelado, pelo menos dois", () => {
    assert.deepEqual(campos(schemaNotaFornecedor.safeParse({ ...base, condicao: "A_VISTA" })), ["parcelas"]);
    assert.deepEqual(campos(schemaNotaFornecedor.safeParse({ ...base, parcelas: [{ vencimento: "2027-01-10", valor: "100,00" }] })), ["parcelas"]);
    assert.ok(schemaNotaFornecedor.safeParse({ ...base, condicao: "A_VISTA", formaPagamento: "PIX", parcelas: [{ vencimento: "2027-01-10", valor: "100,00" }] }).success);
  });
  test("forma de pagamento só boleto, Pix ou cartão", () => {
    assert.deepEqual(campos(schemaNotaFornecedor.safeParse({ ...base, formaPagamento: "DINHEIRO" })), ["formaPagamento"]);
  });
});
