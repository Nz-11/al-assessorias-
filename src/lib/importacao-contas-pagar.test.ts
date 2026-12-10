import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { interpretarPlanilhaContas, lerForma, type LinhaImportada, type ResultadoImportacao } from "@/lib/importacao-contas-pagar";

const CAB = ["Fornecedor*", "Nº da nota", "Valor total*", "Vencimento*", "Parcelas", "Forma de pagamento", "Observação"];

function linhasDe(r: ResultadoImportacao): LinhaImportada[] {
  assert.ok("linhas" in r, JSON.stringify(r));
  return r.linhas;
}

describe("importação de contas a pagar", () => {
  test("lê notas à vista e parceladas (data do Excel, texto e valores BR)", () => {
    const r = interpretarPlanilhaContas([
      ["Notas de dezembro"],
      CAB,
      ["Papelaria Central", 12345, 1500, 46032, 3, "Boleto", "material"],
      ["Gráfica Silva", "NF-88", "R$ 1.234,56", "10/01/2027", "", "pix", ""],
      [null, null, null, null, null, null, null],
    ]);
    assert.ok("mapeamento" in r);
    assert.equal(r.mapeamento.linhaCabecalho, 1);
    const [a, b] = linhasDe(r);
    assert.deepEqual(a.erros, []);
    assert.equal(a.linha, 3);
    assert.equal(a.numero, "12345");
    assert.equal(a.condicao, "PARCELADO");
    assert.equal(a.vencimento, "2026-01-10"); // serial 46032 do Excel
    assert.deepEqual(a.parcelasGeradas.map((p) => p.centavos), [50000, 50000, 50000]);
    assert.deepEqual(b.erros, []);
    assert.equal(b.valorCentavos, 123456);
    assert.equal(b.forma, "PIX");
  });

  test("nº e forma são opcionais: S/N e forma padrão", () => {
    const r = interpretarPlanilhaContas(
      [
        ["Fornecedor", "Valor", "Vencimento"],
        ["Energia SA", "250,00", "15/01/2027"],
      ],
      { formaPadrao: "PIX" },
    );
    const [l] = linhasDe(r);
    assert.deepEqual(l.erros, []);
    assert.equal(l.numero, "S/N");
    assert.equal(l.forma, "PIX");
    const sem = linhasDe(interpretarPlanilhaContas([["Fornecedor", "Valor", "Vencimento"], ["Energia SA", "250,00", "15/01/2027"]]));
    assert.deepEqual(sem[0].erros, ["Sem forma de pagamento: escolha a forma padrão."]);
  });

  test("notas sem número não são tratadas como repetidas", () => {
    const l = linhasDe(interpretarPlanilhaContas([["Fornecedor", "Valor", "Vencimento"], ["Água", "10", "10/01/2027"], ["Água", "10", "10/02/2027"]], { formaPadrao: "BOLETO" }));
    assert.deepEqual(l.map((x) => x.erros), [[], []]);
  });

  test("aponta o motivo de cada linha recusada", () => {
    const l = linhasDe(
      interpretarPlanilhaContas([
        CAB,
        ["", "", "abc", "31/02/2027", "100", "Dinheiro", ""],
        ["Fornecedor A", "1", "100", "10/01/2027", "", "Cartão de crédito", ""],
        ["fornecedor a", "1", "100", "10/01/2027", "", "Boleto", ""],
      ]),
    );
    assert.deepEqual(l[0].erros, [
      "Fornecedor vazio.",
      "Valor total ilegível.",
      "Vencimento ilegível (use dd/mm/aaaa).",
      "Parcelas deve ser um número inteiro de 1 a 48.",
      "Forma de pagamento deve ser Boleto, Pix ou Cartão.",
    ]);
    assert.deepEqual(l[1].erros, []);
    assert.deepEqual(l[2].erros, ["Nota repetida na planilha (linha 3)."]);
  });

  test("cabeçalho com outros nomes: pede para indicar as colunas, com amostra", () => {
    const planilha = [
      ["EMPRESA X - PAGAMENTOS"],
      ["Razão", "Doc", "Quanto", "Quando"],
      ["Papelaria", "10", "100,00", "10/01/2027"],
    ];
    const r = interpretarPlanilhaContas(planilha);
    assert.ok("mapear" in r, JSON.stringify(r));
    assert.equal(r.mapear.colunas, 4);
    assert.deepEqual(r.mapear.linhas[1], ["Razão", "Doc", "Quanto", "Quando"]);

    // O usuário indica: cabeçalho na 2ª linha; A = fornecedor, B = nº, C = valor, D = vencimento.
    const l = linhasDe(interpretarPlanilhaContas(planilha, { mapeamento: { linhaCabecalho: 1, colunas: { fornecedor: 0, numero: 1, valor: 2, vencimento: 3 } }, formaPadrao: "BOLETO" }));
    assert.equal(l.length, 1);
    assert.deepEqual(l[0].erros, []);
    assert.equal(l[0].linha, 3);
  });

  test("planilha sem cabeçalho (dados desde a 1ª linha)", () => {
    const l = linhasDe(interpretarPlanilhaContas([["Papelaria", "100,00", "10/01/2027"]], { mapeamento: { linhaCabecalho: -1, colunas: { fornecedor: 0, valor: 1, vencimento: 2 } }, formaPadrao: "PIX" }));
    assert.equal(l[0].linha, 1);
    assert.deepEqual(l[0].erros, []);
  });

  test("mapeamento sem coluna obrigatória volta a pedir as colunas", () => {
    const r = interpretarPlanilhaContas([["a", "b"], ["1", "2"]], { mapeamento: { linhaCabecalho: 0, colunas: { fornecedor: 0, valor: 1 } } });
    assert.ok("mapear" in r);
    assert.equal(r.motivo, "Indique a coluna de: Vencimento.");
  });

  test("linha de exemplo do modelo esquecida não é importada", () => {
    const l = linhasDe(interpretarPlanilhaContas([CAB, ["Exemplo: Papelaria Central Ltda (apague esta linha)", "12345", 1500, "10/01/2027", 3, "Boleto", ""]]));
    assert.deepEqual(l[0].erros, ["Linha de exemplo do modelo: apague-a."]);
  });

  test("formas aceitas", () => {
    assert.equal(lerForma("BOLETO BANCÁRIO"), "BOLETO");
    assert.equal(lerForma("Pix"), "PIX");
    assert.equal(lerForma("Cartão"), "CARTAO");
    assert.equal(lerForma("cheque"), null);
  });
});
