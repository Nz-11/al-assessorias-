import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { interpretarPlanilhaContas, lerForma } from "@/lib/importacao-contas-pagar";

const CAB = ["Fornecedor*", "Nº da nota*", "Valor total*", "Vencimento*", "Parcelas", "Forma de pagamento*", "Observação"];

describe("importação de contas a pagar", () => {
  test("lê notas à vista e parceladas (data do Excel, texto e valores BR)", () => {
    const r = interpretarPlanilhaContas([
      ["Notas de dezembro"],
      CAB,
      ["Papelaria Central", 12345, 1500, 46032, 3, "Boleto", "material"],
      ["Gráfica Silva", "NF-88", "R$ 1.234,56", "10/01/2027", "", "pix", ""],
      [null, null, null, null, null, null, null],
    ]);
    assert.ok(!("erro" in r));
    assert.equal(r.linhaCabecalho, 2);
    assert.equal(r.linhas.length, 2);
    const [a, b] = r.linhas;
    assert.deepEqual(a.erros, []);
    assert.equal(a.linha, 3);
    assert.equal(a.numero, "12345");
    assert.equal(a.condicao, "PARCELADO");
    assert.equal(a.vencimento, "2026-01-10"); // serial 46032 do Excel
    assert.deepEqual(a.parcelasGeradas.map((p) => p.centavos), [50000, 50000, 50000]);
    assert.deepEqual(b.erros, []);
    assert.equal(b.valorCentavos, 123456);
    assert.equal(b.condicao, "A_VISTA");
    assert.equal(b.forma, "PIX");
    assert.equal(b.vencimento, "2027-01-10");
  });

  test("aponta o motivo de cada linha recusada", () => {
    const r = interpretarPlanilhaContas([
      CAB,
      ["", "", "abc", "31/02/2027", "100", "Dinheiro", ""],
      ["Fornecedor A", "1", "100", "10/01/2027", "", "Cartão de crédito", ""],
      ["fornecedor a", "1", "100", "10/01/2027", "", "Boleto", ""],
    ]);
    assert.ok(!("erro" in r));
    assert.deepEqual(r.linhas[0].erros, [
      "Fornecedor vazio.",
      "Nº da nota vazio.",
      "Valor total ilegível.",
      "Vencimento ilegível (use dd/mm/aaaa).",
      "Parcelas deve ser um número inteiro de 1 a 48.",
      "Forma de pagamento deve ser Boleto, Pix ou Cartão.",
    ]);
    assert.deepEqual(r.linhas[1].erros, []);
    assert.equal(r.linhas[1].forma, "CARTAO");
    assert.deepEqual(r.linhas[2].erros, ["Nota repetida na planilha (linha 3)."]);
  });

  test("sem cabeçalho ou sem colunas obrigatórias, explica o que falta", () => {
    assert.ok("erro" in interpretarPlanilhaContas([["a", "b"], ["1", "2"]]));
    const r = interpretarPlanilhaContas([["Fornecedor", "Valor", "Vencimento"], ["X", "1", "10/01/2027"]]);
    assert.deepEqual(r, { erro: "Falta a coluna “Nº da nota”." });
  });

  test("linha de exemplo do modelo esquecida não é importada", () => {
    const r = interpretarPlanilhaContas([CAB, ["Exemplo: Papelaria Central Ltda (apague esta linha)", "12345", 1500, "10/01/2027", 3, "Boleto", ""]]);
    assert.ok(!("erro" in r));
    assert.deepEqual(r.linhas[0].erros, ["Linha de exemplo do modelo: apague-a."]);
  });

  test("formas aceitas", () => {
    assert.equal(lerForma("BOLETO BANCÁRIO"), "BOLETO");
    assert.equal(lerForma("Pix"), "PIX");
    assert.equal(lerForma("Cartão"), "CARTAO");
    assert.equal(lerForma("cheque"), null);
  });
});
