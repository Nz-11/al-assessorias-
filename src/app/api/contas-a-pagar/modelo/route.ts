import { eEquipe, obterUsuarioAtual } from "@/lib/sessao";
import { escreverXlsx } from "@/lib/planilhas/xlsx";
import { COLUNAS_MODELO } from "@/lib/importacao-contas-pagar";

/** Modelo .xlsx para importar notas de fornecedor (uma linha por nota). */
export async function GET() {
  const usuario = await obterUsuarioAtual();
  if (!usuario) return new Response("Sessão expirada.", { status: 401 });
  if (!eEquipe(usuario)) return new Response("Sem permissão.", { status: 403 });
  const hoje = new Date();
  const venc = (dias: number) => new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() + dias));
  const arquivo = escreverXlsx([
    {
      nome: "Notas",
      colunas: [
        { titulo: COLUNAS_MODELO[0].titulo, largura: 32 },
        { titulo: COLUNAS_MODELO[1].titulo, largura: 14 },
        { titulo: COLUNAS_MODELO[2].titulo, tipo: "moeda", largura: 14 },
        { titulo: COLUNAS_MODELO[3].titulo, tipo: "data", largura: 14 },
        { titulo: COLUNAS_MODELO[4].titulo, tipo: "inteiro", largura: 10 },
        { titulo: COLUNAS_MODELO[5].titulo, largura: 20 },
        { titulo: COLUNAS_MODELO[6].titulo, largura: 36 },
      ],
      linhas: [
        ["Exemplo: Papelaria Central Ltda (apague esta linha)", "12345", 1500, venc(10), 3, "Boleto", "Parcelado em 3x a partir do vencimento"],
        ["Exemplo: Gráfica Silva (apague esta linha)", "889", 420.5, venc(5), 1, "Pix", ""],
      ],
    },
    {
      nome: "Como preencher",
      colunas: [{ titulo: "Coluna", largura: 22 }, { titulo: "Como preencher", largura: 90 }],
      linhas: [
        ["Fornecedor*", "Nome do fornecedor."],
        ["Nº da nota", "Número da nota fiscal (opcional; sem número entra como S/N)."],
        ["Valor total*", "Valor total da nota, ex.: 1500 ou 1.500,00."],
        ["Vencimento*", "Data no formato dd/mm/aaaa. Se parcelado, é o 1º vencimento; as demais parcelas vencem mês a mês."],
        ["Parcelas", "Quantidade de parcelas (1 a 48). Vazio ou 1 = à vista. O valor é dividido igualmente."],
        ["Forma de pagamento", "Boleto, Pix ou Cartão (opcional; vazio = forma padrão escolhida na importação)."],
        ["Observação", "Opcional."],
        ["", "Uma linha por nota. Notas já lançadas (mesmo fornecedor e número) são ignoradas. Máximo de 300 notas por arquivo. Também é possível importar a sua própria planilha: se as colunas não forem reconhecidas, o app pede para indicar qual é qual."],
      ],
    },
  ]);
  return new Response(arquivo as unknown as BodyInit, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="modelo-contas-a-pagar.xlsx"',
      "cache-control": "no-store",
    },
  });
}
