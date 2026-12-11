import type { FunctionDeclaration } from "@google/generative-ai";
import { SchemaType } from "@google/generative-ai";

export const expenseDeclarations: FunctionDeclaration[] = [
  {
    name: "deleteExpense",
    description:
      "記録済みの支出を削除する。listRecentExpensesで対象IDと登録日時を確認してから使う。IDが大きいほど新しく登録された記録。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: { id: { type: SchemaType.NUMBER, description: "支出ID" } },
      required: ["id"],
    },
  },
  {
    name: "updateExpense",
    description: "既存支出を部分更新する",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        id: { type: SchemaType.NUMBER },
        amount: { type: SchemaType.NUMBER },
        category: { type: SchemaType.STRING },
        description: { type: SchemaType.STRING, nullable: true, description: "メモ。nullで削除" },
        date: { type: SchemaType.STRING },
        purchase_source: { type: SchemaType.STRING },
      },
      required: ["id"],
    },
  },
  {
    name: "addExpense",
    description:
      "支出を1件、家計簿に記録する。1回の支払いのレシート・明細の画像から記録するときは使わず addReceiptExpenses を使う。" +
      "カテゴリは: 食費, 日用品, 交通費, 光熱費, 通信費, 医療費, 娯楽, 衣服, その他。" +
      "ユーザーが明示していない情報を推測して補いません。purchase_sourceが不明な場合は「不明」で記録します。" +
      "descriptionには必ず商品名を書き、割引があった場合はその後ろに (割引〇〇円引き) を付けます。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        amount: {
          type: SchemaType.NUMBER,
          description: "金額（円、整数）。割引後に実際に支払った税込の金額",
        },
        category: {
          type: SchemaType.STRING,
          description: "カテゴリ: 食費, 日用品, 交通費, 光熱費, 通信費, 医療費, 娯楽, 衣服, その他",
        },
        description: {
          type: SchemaType.STRING,
          description:
            "商品名・内容（レシートや会話に書かれた名称）。割引がある場合は「商品名 (割引〇〇円引き)」の形にする。割引表記だけを書かない",
        },
        date: {
          type: SchemaType.STRING,
          description: "支出日 (YYYY-MM-DD形式、デフォルト今日)",
        },
        purchase_source: {
          type: SchemaType.STRING,
          description: "購入した場所・店舗名。明示がなければ「不明」",
        },
      },
      required: ["amount", "category"],
    },
  },
  {
    name: "addReceiptExpenses",
    description:
      "1回の支払いのレシート・明細の画像1枚分の商品をまとめて家計簿に記録する。日付や店が行ごとに違う一覧には使わない。" +
      "価格はレシートに印字された数字をそのまま渡す。外税なら税込への換算と税額の按分はこのツールが行う。" +
      "明細から計算した税込合計がレシートの合計と合わなければ何も記録せずエラーを返すので、画像を確かめ直して呼び直す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        tax_display: {
          type: SchemaType.STRING,
          format: "enum",
          enum: ["外税", "内税"],
          description:
            "外税: 商品の価格が税抜で、小計の後に消費税が足される（「外税8%対象額」「外税 ¥xx」など）。" +
            "内税: 商品の価格が税込（「内税」「(内消費税等 ¥xx)」「税込」など）",
        },
        total: {
          type: SchemaType.NUMBER,
          description: "レシートの「合計」欄の税込金額（円、整数）。税抜の小計ではない",
        },
        items: {
          type: SchemaType.ARRAY,
          description:
            "レシートの商品。値引き行は独立した商品にせず、直前の商品の price に反映する",
          items: {
            type: SchemaType.OBJECT,
            properties: {
              description: {
                type: SchemaType.STRING,
                description: "商品名。値引きがある場合は「商品名 (割引〇〇円引き)」の形にする",
              },
              category: {
                type: SchemaType.STRING,
                description:
                  "カテゴリ: 食費, 日用品, 交通費, 光熱費, 通信費, 医療費, 娯楽, 衣服, その他",
              },
              price: {
                type: SchemaType.NUMBER,
                description:
                  "レシートに印字された金額（円、整数）。値引きがあれば値引き後。外税なら税抜のまま渡し、自分で税を足さない",
              },
              tax_rate: {
                type: SchemaType.NUMBER,
                description:
                  "消費税率（%）: 8 または 10（非課税なら 0）。軽減税率の印（※・*・軽 など）が付いた商品は 8。外税のときは必須",
              },
            },
            required: ["description", "category", "price"],
          },
        },
        date: {
          type: SchemaType.STRING,
          description: "レシートの日付 (YYYY-MM-DD形式、なければ省略して今日)",
        },
        purchase_source: {
          type: SchemaType.STRING,
          description: "店舗名。読み取れなければ「不明」",
        },
        image_number: {
          type: SchemaType.NUMBER,
          description:
            "このレシートが添付画像の何枚目か（1から。画像が1枚なら1）。呼び直すときも同じ番号にする",
        },
      },
      required: ["tax_display", "total", "items", "image_number"],
    },
  },
  {
    name: "setMonthlyBudget",
    description:
      "先生の月次予算上限を設定・変更する。「今月の予算を〇〇円にして」「予算を変更して」などと言われた時に呼び出す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        budget: {
          type: SchemaType.NUMBER,
          description: "設定する月次予算上限（円、整数）",
        },
      },
      required: ["budget"],
    },
  },
  {
    name: "getMonthlyBudgetInfo",
    description:
      "今月の予算・支出・残額を確認する。「今月の予算残りは？」「あとどのくらい使える？」などと聞かれた時に呼び出す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {},
    },
  },
  {
    name: "saveMemory",
    description:
      "先生から教わった事実・定型情報をDBに記憶として保存する。" +
      "例: 「大学片道バス330円」「家賃は毎月55000円」「ガス代は電気ガス会社から引き落とし」など。" +
      "先生が「〇〇を覚えておいて」「今後〇〇は〇〇として記録して」と言った場合に呼び出す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        content: {
          type: SchemaType.STRING,
          description: "記憶する内容（例: '大学片道バス330円'）",
        },
        module: {
          type: SchemaType.STRING,
          description:
            "関連モジュール: expenses（家計）, schedules（予定）, tasks（タスク）, general（汎用）",
        },
      },
      required: ["content"],
    },
  },
  {
    name: "searchMemories",
    description:
      "DBに保存された記憶・知識をキーワード検索する。" +
      "家計記録・予定登録・タスク追加の前に、関連する事実がないか自主的に検索して補完に活用すること。" +
      "例: バスの費用を記録する前に searchMemories('バス') を呼んで定型金額を確認する。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        query: {
          type: SchemaType.STRING,
          description: "検索キーワード（例: 'バス', '家賃', 'ガス'）",
        },
        module: {
          type: SchemaType.STRING,
          description: "絞り込むモジュール（任意）: expenses, schedules, tasks, general",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "listMemories",
    description:
      "保存されているすべての記憶の一覧を取得する。先生が「何を覚えてる？」と聞いた時などに呼び出す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        module: {
          type: SchemaType.STRING,
          description: "絞り込むモジュール（任意）: expenses, schedules, tasks, general",
        },
      },
      required: [],
    },
  },
  {
    name: "updateMemory",
    description:
      "保存済みの記憶をIDを指定して内容を書き換える。" +
      "先生が「〇〇の記憶を〇〇に変えて」「〇〇を訂正して」と言った時はこれを使う。削除→再登録はしないこと。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        id: {
          type: SchemaType.NUMBER,
          description: "更新する記憶のID（listMemoriesで確認できる）",
        },
        content: {
          type: SchemaType.STRING,
          description: "新しい記憶内容",
        },
        module: {
          type: SchemaType.STRING,
          description: "変更後のモジュール（任意）: expenses, schedules, tasks, general",
        },
      },
      required: ["id", "content"],
    },
  },
  {
    name: "deleteMemory",
    description: "保存された記憶をIDで削除する。先生が「〇〇の記憶を消して」と言った時に呼び出す。",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        id: {
          type: SchemaType.NUMBER,
          description: "削除する記憶のID（listMemoriesで確認できる）",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "getMonthlySummary",
    description: "月間の支出サマリーを取得する",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        year: { type: SchemaType.NUMBER, description: "年 (デフォルト今年)" },
        month: { type: SchemaType.NUMBER, description: "月 (デフォルト今月)" },
      },
    },
  },
  {
    name: "getCategoryBreakdown",
    description: "月間のカテゴリ別支出内訳を取得する",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        year: { type: SchemaType.NUMBER, description: "年 (デフォルト今年)" },
        month: { type: SchemaType.NUMBER, description: "月 (デフォルト今月)" },
      },
    },
  },
  {
    name: "listRecentExpenses",
    description: "直近の支出履歴を取得する。各行にID・登録日時を含む",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        count: { type: SchemaType.NUMBER, description: "取得件数 (デフォルト10件)" },
      },
    },
  },
];
