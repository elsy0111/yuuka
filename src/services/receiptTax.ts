export const TAX_DISPLAYS = ["外税", "内税"] as const;
export type TaxDisplay = (typeof TAX_DISPLAYS)[number];
export const TAX_RATES = [0, 8, 10] as const;

export interface ReceiptLine {
  /** レシートに印字された金額（品目ごとの値引き後） */
  price: number;
  /** 消費税率（%） */
  taxRate: number;
}

export type ReceiptAmounts =
  | { ok: true; amounts: number[]; adjustment: number }
  | { ok: false; computed: number; message: string };

/** 外税の税額は税率ごとの対象額にかけて切り捨て，最大剰余法で品目へ配る */
function addExclusiveTax(lines: ReceiptLine[]): number[] {
  const amounts = lines.map((l) => l.price + Math.floor((l.price * l.taxRate) / 100));
  for (const rate of new Set(lines.map((l) => l.taxRate))) {
    const group = lines.map((l, i) => ({ ...l, i })).filter((l) => l.taxRate === rate);
    const groupTax = Math.floor((group.reduce((s, l) => s + l.price, 0) * rate) / 100);
    const floored = group.reduce((s, l) => s + Math.floor((l.price * rate) / 100), 0);
    const byRemainder = group.sort(
      (a, b) =>
        ((b.price * rate) % 100) - ((a.price * rate) % 100) || b.price - a.price || a.i - b.i,
    );
    for (const l of byRemainder.slice(0, groupTax - floored)) amounts[l.i] += 1;
  }
  return amounts;
}

/**
 * レシートの明細を税込金額に直し，レシートの合計欄と照合する．
 * 外税で店の端数処理の違いによる差（税率の種類数まで）は最も高い品目で吸収する．
 */
export function toTaxIncludedAmounts(
  lines: ReceiptLine[],
  taxDisplay: TaxDisplay,
  total: number,
): ReceiptAmounts {
  const amounts = taxDisplay === "外税" ? addExclusiveTax(lines) : lines.map((l) => l.price);
  const computed = amounts.reduce((s, a) => s + a, 0);
  const diff = total - computed;
  const taxedRates = new Set(lines.map((l) => l.taxRate).filter((r) => r > 0));
  const tolerance = taxDisplay === "外税" ? taxedRates.size : 0;
  if (diff !== 0 && Math.abs(diff) <= tolerance) {
    const largest = amounts.indexOf(Math.max(...amounts));
    if (amounts[largest] + diff > 0) {
      amounts[largest] += diff;
      return { ok: true, amounts, adjustment: diff };
    }
  }
  if (diff === 0) return { ok: true, amounts, adjustment: 0 };
  return {
    ok: false,
    computed,
    message:
      `明細から計算した税込合計 ${computed}円 が、レシートの合計 ${total}円 と合いません。` +
      "外税か内税か、各商品の金額と税率（軽減税率8%の印）、値引き行、読み落とした商品、" +
      "レシート全体への値引きを画像で確かめ直してください。",
  };
}
