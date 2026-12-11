import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), "yuuka-receipt-tax-test-"));
process.chdir(tempDir);
process.env.DISCORD_TOKEN = "test-token";
process.env.DB_PATH = path.join(tempDir, "receipt-tax.db");

const [migrations, db, functions, tax] = await Promise.all([
  import("../src/db/migrations.js"),
  import("../src/db/database.js"),
  import("../src/functions/expenseFunctions.js"),
  import("../src/services/receiptTax.js"),
]);
migrations.runMigrations();
db.getDb()
  .prepare("INSERT INTO users (discord_id, username, password_hash) VALUES (?, ?, ?)")
  .run("alice", "Alice", "test");

test.after(() => {
  db.closeDb();
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const count = () =>
  (db.getDb().prepare("SELECT COUNT(*) AS c FROM expenses").get() as { c: number }).c;

const aeonItems = [
  { description: "国産豚肉もも生姜焼 (割引105円引き)", category: "食費", price: 245, tax_rate: 8 },
  { description: "アルミホイル", category: "日用品", price: 188, tax_rate: 10 },
  { description: "くまもと牧場牛乳", category: "食費", price: 238, tax_rate: 8 },
  { description: "消臭元PROタバコスト", category: "日用品", price: 298, tax_rate: 10 },
  { description: "フルグラ", category: "食費", price: 698, tax_rate: 8 },
];

test("外税 prices are converted so that the items add up to the receipt total", () => {
  const result = tax.toTaxIncludedAmounts(
    aeonItems.map((i) => ({ price: i.price, taxRate: i.tax_rate })),
    "外税",
    1809,
  );
  assert.deepEqual(result, { ok: true, amounts: [264, 206, 257, 328, 754], adjustment: 0 });
});

test("a one-yen rounding difference per tax rate is absorbed by the largest item", () => {
  const result = tax.toTaxIncludedAmounts(
    [
      { price: 282, taxRate: 8 },
      { price: 298, taxRate: 8 },
    ],
    "外税",
    627,
  );
  assert.deepEqual(result, { ok: true, amounts: [304, 323], adjustment: 1 });
});

test("the other real 外税 receipts come out exactly", () => {
  const at8 = (...prices: number[]) => prices.map((price) => ({ price, taxRate: 8 }));
  assert.deepEqual(tax.toTaxIncludedAmounts(at8(282, 298), "外税", 626), {
    ok: true,
    amounts: [304, 322],
    adjustment: 0,
  });
  assert.deepEqual(tax.toTaxIncludedAmounts(at8(175, 242, 238, 228), "外税", 953), {
    ok: true,
    amounts: [189, 261, 257, 246],
    adjustment: 0,
  });
});

test("differences beyond one yen per taxed rate are rejected, and 0% does not widen that", () => {
  const lines = [
    { price: 282, taxRate: 8 },
    { price: 298, taxRate: 8 },
  ];
  assert.equal(tax.toTaxIncludedAmounts(lines, "外税", 628).ok, false);
  const mixed = [
    { price: 100, taxRate: 0 },
    { price: 100, taxRate: 8 },
    { price: 100, taxRate: 10 },
  ];
  assert.deepEqual(tax.toTaxIncludedAmounts(mixed, "外税", 318), {
    ok: true,
    amounts: [100, 108, 110],
    adjustment: 0,
  });
  assert.equal(tax.toTaxIncludedAmounts(mixed, "外税", 315).ok, false);
  const withExempt = [
    { price: 5000, taxRate: 0 },
    { price: 100, taxRate: 8 },
    { price: 107, taxRate: 8 },
  ];
  assert.deepEqual(tax.toTaxIncludedAmounts(withExempt, "外税", 5224), {
    ok: true,
    amounts: [5000, 108, 116],
    adjustment: 1,
  });
});

test("内税 prices must match the total exactly", () => {
  assert.equal(tax.toTaxIncludedAmounts([{ price: 198, taxRate: 0 }], "内税", 198).ok, true);
  assert.equal(tax.toTaxIncludedAmounts([{ price: 198, taxRate: 0 }], "内税", 199).ok, false);
});

test("a 外税 receipt is recorded with tax-included amounts", () => {
  const result = JSON.parse(
    functions.addReceiptExpenses("alice", {
      tax_display: "外税",
      total: 1809,
      items: aeonItems,
      date: "2026-12-01",
      purchase_source: "イオン福岡伊都店",
    }),
  );
  assert.equal(result.success, true);
  assert.deepEqual(
    result.expenses.map((e: { amount: number }) => e.amount),
    [264, 206, 257, 328, 754],
  );
  assert.ok(
    result.expenses.every(
      (e: { date: string; purchase_source: string }) =>
        e.date === "2026-12-01" && e.purchase_source === "イオン福岡伊都店",
    ),
  );
});

test("tax-excluded prices passed as 内税 or a subtotal passed as total record nothing", () => {
  const before = count();
  for (const args of [
    { tax_display: "内税", total: 1809, items: aeonItems },
    { tax_display: "外税", total: 1667, items: aeonItems },
  ] as const) {
    const result = JSON.parse(
      functions.addReceiptExpenses("alice", { ...args, items: [...args.items] }),
    );
    assert.equal(result.success, false);
    assert.match(result.message, /合わないため、記録していません/);
    assert.match(result.message, /フルグラ 698円( 8%)? \[食費\]/);
    assert.match(result.message, /日付なし、店舗不明/);
  }
  assert.equal(count(), before);
});

test("invalid items are rejected before anything is recorded", () => {
  const before = count();
  for (const items of [
    [{ ...aeonItems[0], tax_rate: undefined }],
    [{ ...aeonItems[0], price: 0 }],
    [{ ...aeonItems[0], category: "雑費" }],
    [{ ...aeonItems[0], description: " " }],
    [],
  ]) {
    const result = JSON.parse(
      functions.addReceiptExpenses("alice", { tax_display: "外税", total: 264, items }),
    );
    assert.equal(result.success, false);
  }
  assert.equal(count(), before);
});

test("each attached image gets its own retry key, whatever the date or store", () => {
  const call = (image_number: number | undefined, date: string, total: number) =>
    JSON.parse(
      functions.addReceiptExpenses("alice", {
        tax_display: "外税",
        total,
        items: aeonItems,
        date,
        image_number,
      }),
    );
  const failed = call(2, "2026/12/01", 1809);
  const mismatched = call(2, "2026-12-01", 1667);
  const retried = call(2, "2026-12-01", 1809);
  assert.equal(failed.success, false);
  assert.equal(mismatched.success, false);
  assert.equal(retried.success, true);
  assert.equal(failed.retryKey, retried.retryKey);
  assert.equal(mismatched.retryKey, retried.retryKey);
  assert.match(mismatched.message, /2枚目、2026-12-01、店舗不明、外税/);
  assert.equal(call(undefined, "2026-12-01", 1667).retryKey, undefined);
  assert.equal(call(0, "2026-12-01", 1809).success, false);
});
