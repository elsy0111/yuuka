import { getDb } from "../db/database.js";
import * as expenseRepo from "../db/expenseRepo.js";
import { getMonthlyBudget, updateMonthlyBudget } from "../db/userRepo.js";
import {
  TAX_DISPLAYS,
  TAX_RATES,
  type TaxDisplay,
  toTaxIncludedAmounts,
} from "../services/receiptTax.js";
import { currentMonthLabel, formatCurrency, formatDate } from "../utils/formatters.js";

function isValidDate(date: unknown): boolean {
  return (
    date === undefined ||
    (typeof date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date)
  );
}

export function addExpense(
  userId: string,
  args: {
    amount: number;
    category: string;
    description?: string;
    date?: string;
    source?: string;
    purchase_source?: string;
  },
): string {
  const categories = new Set<string>(expenseRepo.CATEGORIES);
  const problems: string[] = [];
  if (!Number.isSafeInteger(args.amount) || args.amount <= 0)
    problems.push(`amount=${JSON.stringify(args.amount)} は正の整数ではありません`);
  if (typeof args.category !== "string" || !categories.has(args.category))
    problems.push(`category=${JSON.stringify(args.category)} は定義済みカテゴリではありません`);
  if (!isValidDate(args.date))
    problems.push(`date=${JSON.stringify(args.date)} は YYYY-MM-DD 形式ではありません`);
  if (args.description !== undefined && typeof args.description !== "string")
    problems.push("description が文字列ではありません");
  if (args.purchase_source !== undefined && typeof args.purchase_source !== "string")
    problems.push("purchase_source が文字列ではありません");
  if (problems.length > 0) {
    return JSON.stringify({
      success: false,
      message: `支出の入力が不正です（${problems.join("、")}）。`,
    });
  }
  const expense = expenseRepo.addExpense(
    userId,
    args.amount,
    args.category,
    args.description,
    args.date,
    args.source ?? "discord",
    args.purchase_source ?? "不明",
  );
  return JSON.stringify({
    success: true,
    message: `#${expense.id} ${formatCurrency(expense.amount)} (${expense.category}) を記録しました${expense.description ? ` — ${expense.description}` : ""}`,
    expense,
  });
}

interface ReceiptItemArgs {
  description: string;
  category: string;
  price: number;
  tax_rate?: number;
}

export function addReceiptExpenses(
  userId: string,
  args: {
    tax_display: TaxDisplay;
    total: number;
    items: ReceiptItemArgs[];
    date?: string;
    purchase_source?: string;
    image_number?: number;
  },
): string {
  const categories = new Set<string>(expenseRepo.CATEGORIES);
  const rates = new Set<number>(TAX_RATES);
  const isExclusive = args.tax_display === "外税";
  const problems: string[] = [];
  const hasImageNumber = Number.isSafeInteger(args.image_number) && (args.image_number ?? 0) >= 1;
  if (args.image_number !== undefined && !hasImageNumber)
    problems.push(`image_number=${JSON.stringify(args.image_number)} は1以上の整数ではありません`);
  const retryKey = hasImageNumber ? `image:${args.image_number}` : undefined;
  if (!TAX_DISPLAYS.includes(args.tax_display))
    problems.push(
      `tax_display=${JSON.stringify(args.tax_display)} は「外税」か「内税」ではありません`,
    );
  if (!Number.isSafeInteger(args.total) || args.total <= 0)
    problems.push(`total=${JSON.stringify(args.total)} は正の整数ではありません`);
  if (!isValidDate(args.date))
    problems.push(`date=${JSON.stringify(args.date)} は YYYY-MM-DD 形式ではありません`);
  if (args.purchase_source !== undefined && typeof args.purchase_source !== "string")
    problems.push("purchase_source が文字列ではありません");
  if (!Array.isArray(args.items) || args.items.length === 0 || args.items.length > 100)
    problems.push("items は1〜100件の配列にしてください");
  else
    for (const [i, item] of args.items.entries()) {
      if (!item || typeof item !== "object") {
        problems.push(`items[${i}] が不正です`);
        continue;
      }
      if (!Number.isSafeInteger(item.price) || item.price <= 0)
        problems.push(`items[${i}].price=${JSON.stringify(item.price)} は正の整数ではありません`);
      if (typeof item.category !== "string" || !categories.has(item.category))
        problems.push(
          `items[${i}].category=${JSON.stringify(item.category)} は定義済みカテゴリではありません`,
        );
      if (typeof item.description !== "string" || !item.description.trim())
        problems.push(`items[${i}].description に商品名がありません`);
      if (isExclusive && !rates.has(item.tax_rate as number))
        problems.push(
          `items[${i}].tax_rate=${JSON.stringify(item.tax_rate)} は 0, 8, 10 のいずれかではありません`,
        );
    }
  if (problems.length > 0) {
    return JSON.stringify({
      success: false,
      message: `レシートの入力が不正です（${problems.join("、")}）。何も記録していません。`,
      retryKey,
    });
  }

  const result = toTaxIncludedAmounts(
    args.items.map((item) => ({
      price: item.price,
      taxRate: isExclusive ? (item.tax_rate ?? 0) : 0,
    })),
    args.tax_display,
    args.total,
  );
  if (!result.ok) {
    const read = args.items
      .map(
        (item) =>
          `${item.description} ${item.price}円${isExclusive ? ` ${item.tax_rate}%` : ""} [${item.category}]`,
      )
      .join("、");
    return JSON.stringify({
      success: false,
      message:
        `レシートの合計 ${formatCurrency(args.total)} と、読み取った明細から計算した税込合計 ${formatCurrency(result.computed)} が合わないため、記録していません。` +
        `読み取った明細（${hasImageNumber ? `${args.image_number}枚目、` : ""}${args.date ?? "日付なし"}、${args.purchase_source?.trim() || "店舗不明"}、${args.tax_display}）: ${read}`,
      retryKey,
    });
  }

  const insertAll = getDb().transaction(() =>
    args.items.map((item, i) =>
      expenseRepo.addExpense(
        userId,
        result.amounts[i],
        item.category,
        item.description.trim(),
        args.date,
        "discord",
        args.purchase_source?.trim() || "不明",
      ),
    ),
  );
  const expenses = insertAll();
  const lines = expenses.map(
    (e) => `#${e.id} ${formatCurrency(e.amount)} (${e.category}) — ${e.description}`,
  );
  const note =
    result.adjustment !== 0
      ? `\n端数処理の違いによる ${result.adjustment}円 の差を最も高い品目で調整しました。`
      : "";
  return JSON.stringify({
    success: true,
    message: `レシートの ${expenses.length} 品を税込で記録しました（合計 ${formatCurrency(args.total)}）。\n${lines.join("\n")}${note}`,
    expenses,
    retryKey,
  });
}

export function getMonthlySummary(userId: string, args: { year?: number; month?: number }): string {
  const breakdown = expenseRepo.getMonthlyCategoryBreakdown(userId, args.year, args.month);
  const total = expenseRepo.getMonthlyTotal(userId, args.year, args.month);
  const label = currentMonthLabel(args.year, args.month);

  if (breakdown.length === 0) {
    return JSON.stringify({
      success: true,
      message: `${label}の支出記録はありません。`,
      total: 0,
      breakdown: [],
    });
  }

  const lines = breakdown.map((c) => `${c.category}: ${formatCurrency(c.total)} (${c.count}件)`);
  lines.push(`───────────`);
  lines.push(`合計: ${formatCurrency(total)}`);

  return JSON.stringify({
    success: true,
    message: `${label}の支出サマリー:\n${lines.join("\n")}`,
    total,
    breakdown,
  });
}

export function getCategoryBreakdown(
  userId: string,
  args: { year?: number; month?: number },
): string {
  const breakdown = expenseRepo.getMonthlyCategoryBreakdown(userId, args.year, args.month);
  const total = expenseRepo.getMonthlyTotal(userId, args.year, args.month);
  const label = currentMonthLabel(args.year, args.month);

  if (breakdown.length === 0) {
    return JSON.stringify({
      success: true,
      message: `${label}の支出記録はありません。`,
      total: 0,
      breakdown: [],
    });
  }

  const lines = breakdown.map((c) => {
    const ratio = total > 0 ? ((c.total / total) * 100).toFixed(1) : "0";
    return `${c.category}: ${formatCurrency(c.total)} (${ratio}%, ${c.count}件)`;
  });

  return JSON.stringify({
    success: true,
    message: `${label}のカテゴリ別内訳:\n${lines.join("\n")}\n合計: ${formatCurrency(total)}`,
    total,
    breakdown,
  });
}

export function listRecentExpenses(userId: string, args: { count?: number }): string {
  const expenses = expenseRepo.listRecentExpenses(userId, args.count ?? 10);
  if (expenses.length === 0) {
    return JSON.stringify({
      success: true,
      message: "支出の記録はありません。",
      expenses: [],
    });
  }

  const lines = expenses.map((e) => {
    const desc = e.description ? ` — ${e.description}` : "";
    return `#${e.id} | ${formatDate(e.date)} | ${e.category} | ${formatCurrency(e.amount)}${desc} | 登録 ${e.created_at}`;
  });

  return JSON.stringify({
    success: true,
    message: `直近の支出:\n${lines.join("\n")}`,
    expenses,
  });
}

export function updateExpense(
  userId: string,
  args: {
    id: number;
    amount?: number;
    category?: string;
    description?: string | null;
    date?: string;
    purchase_source?: string;
  },
): string {
  if (
    !Number.isSafeInteger(args.id) ||
    args.id < 1 ||
    !isValidDate(args.date) ||
    (args.amount !== undefined && (!Number.isSafeInteger(args.amount) || args.amount <= 0)) ||
    (args.category !== undefined && (typeof args.category !== "string" || !args.category.trim())) ||
    (args.description !== undefined &&
      args.description !== null &&
      typeof args.description !== "string") ||
    (args.purchase_source !== undefined && typeof args.purchase_source !== "string")
  ) {
    return JSON.stringify({ success: false, message: "支出の入力が不正です。" });
  }
  const expense = expenseRepo.updateExpense(args.id, userId, {
    ...args,
    category: args.category?.trim(),
  });
  return JSON.stringify(
    expense
      ? {
          success: true,
          message: `#${expense.id} を更新しました — ${formatCurrency(expense.amount)} (${expense.category})${expense.description ? ` ${expense.description}` : ""}`,
          expense,
        }
      : { success: false, message: "支出が見つかりません。" },
  );
}

export function deleteExpense(userId: string, args: { id: number }): string {
  if (!Number.isSafeInteger(args.id) || args.id < 1)
    return JSON.stringify({ success: false, message: "記録IDが不正です。" });
  const target = expenseRepo.getExpenseById(args.id);
  const success = expenseRepo.deleteExpense(args.id, userId);
  return JSON.stringify({
    success,
    message:
      success && target
        ? `#${target.id} を削除しました — ${formatCurrency(target.amount)} (${target.category})${target.description ? ` ${target.description}` : ""}`
        : "支出が見つかりません。",
  });
}

export function setMonthlyBudget(userId: string, args: { budget: number }): string {
  const amount = Math.round(args.budget);
  if (amount < 0) {
    return JSON.stringify({ success: false, message: "予算は0以上の金額で設定してください。" });
  }
  const ok = updateMonthlyBudget(userId, amount);
  const current = getMonthlyBudget(userId);
  return JSON.stringify({
    success: ok,
    message: ok
      ? `月次予算を ${formatCurrency(current)} に更新しました。`
      : "予算の更新に失敗しました。",
    budget: current,
  });
}

export function getMonthlyBudgetInfo(userId: string): string {
  const budget = getMonthlyBudget(userId);
  const now = new Date();
  const total = expenseRepo.getMonthlyTotal(userId, now.getFullYear(), now.getMonth() + 1);
  const remaining = budget - total;
  return JSON.stringify({
    success: true,
    message: `今月の予算: ${formatCurrency(budget)} / 支出: ${formatCurrency(total)} / 残り: ${formatCurrency(remaining)}`,
    budget,
    total,
    remaining,
  });
}
