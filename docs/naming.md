# 流水字段命名规范

本文件定义“流水”相关的字段语义与命名。改动这些字段前先读这里，改完用第 7 节的清单自检。

## 1. 为什么需要这份规范

在 0004 迁移之前，同一个概念散落在三套名字里：

- 数据库列 `source_type` 对应 TypeScript 属性 `type`，而 `type` 在不同来源下分别是微信的“交易类型”、支付宝的“交易分类”（其实是消费品类）、银行的“摘要”；
- `flow_category` 同时装着“资金路径”（提现/充值/转账）和“收支方向兜底”（收入/支出）；
- 界面上的“原始交易”列显示的是 `type`，“流水类别”徽章显示的是 `flow_category`，两者名字都容易被读反。

0004 迁移把三件事拆开并改名，结果是：**每个名字自身就能说明它属于哪一层**。

## 2. 三层语义模型

```
① 原始层 statement_*   账单上写什么就存什么，不归一
② 规范层 flow_*        引擎归一化后的资金语义：方向、路径
③ 展示层 display       给人看的类别，收入/支出兜底在这里产生
```

| 概念 | 标识符 | 值域 | 由谁写入 |
|---|---|---|---|
| 账单原始分类 | `statement_type` / `statementType` | 各来源原生词汇（餐饮美食、商户消费、他行汇入…） | 导入适配器 |
| 收支方向 | `flow_direction` / `flowDirection` | `in` / `out` / `neutral` | 适配器（账单“收/支”列） |
| 资金路径 | `flow_kind`（仅复核组表） | `withdrawal` / `recharge` / `investment_in` / `investment_out` | 配对引擎 |
| 流水类别 | `flow_display` / `flowDisplay` | 7 个值，见第 3 节 | `classifyFlowDisplay()` + 人工复核 |

对应代码：

- 类型：[`contracts.ts`](../src/domain/ledger/contracts.ts) 的 `FlowDirection`、`FlowKind`、`FlowDisplay`
- 规则与标签：[`flow-display.ts`](../src/domain/ledger/flow-display.ts) 的 `classifyFlowDisplay()`、`FLOW_DISPLAY_DEFINITIONS`、`flowDisplayLabel()`、`flowKindOf()`
- 表结构：[`schema.ts`](../src/infrastructure/sqlite/schema.ts) 的 `sourceTransactions`、`orderedReconciliationGroups`

## 3. 枚举

```ts
type FlowDirection = "in" | "out" | "neutral";

type FlowKind =
  | "withdrawal"      // 提现：平台 → 银行卡
  | "recharge"        // 充值：银行卡 → 平台
  | "investment_in"   // 理财转入：余额/银行卡 → 零钱通/余额宝
  | "investment_out"  // 理财转出：零钱通/余额宝 → 余额/银行卡
  | "transfer";       // 转账：已导入银行卡之间

type FlowDisplay = FlowKind | "income" | "expense";
```

要点：**`income` / `expense` 不是资金路径，而是方向兜底**。`FlowKind` 里没有它们，`FlowDisplay` 才有。

## 4. 完整标识符对照

| 层 | 数据库 | TypeScript | API 字段 | 界面 |
|---|---|---|---|---|
| 原始分类 | `statement_type` | `statementType` | `statementType` | “原始交易”副行 |
| 方向 | `flow_direction` | `flowDirection` | `flowDirection` | 金额正负号、筛选 |
| 类别 | `flow_display` | `flowDisplay` | `flowDisplay` | “流水类别”徽章 |
| 配对路径 | `flow_kind`（`ordered_reconciliation_groups`） | `flowKind`（`FlowPairReviewGroup`） | `flowKind` | 复核组标题 |

查询参数：`GET /api/transactions?flowDisplay=withdrawal`（旧名 `flowCategory` 已废弃）。
类别统计接口：`GET /api/flow-displays`（旧路径 `/api/flow-categories` 已废弃）。

## 5. 命名规则

1. 新增跨层分类字段禁止裸 `type`、`category`；保留原有交易 `status`，其他状态/分类需带域前缀（`statement_*` / `flow_*` / `match_*` / `review_*`）。
2. 枚举成员必须被字段名覆盖：`flow_kind` 只放路径，`flow_direction` 只放方向，`flow_display` 才允许两者混合。
3. 数据库列名与 TS 属性名机械对应（snake_case ↔ camelCase），不允许 `type: text("source_type")` 这种错位。
4. 中文标签只允许存在于 `FLOW_DISPLAY_DEFINITIONS`；页面里只做“取值 → 查表”，不得硬编码类别词。
5. 新增账单适配器只允许产出 `statementType` 与 `flowDirection`，不允许直接写 `flowDisplay`；类别由 `classifyFlowDisplay()` 统一推断。

## 6. 为什么收入/支出必须留在展示层

直觉上“方向为 in 就是收入”，但当前数据里有 22 笔反例（改造前快照统计）：

| 情况 | 笔数 | 例子 |
|---|---|---|
| 方向 `neutral`，类别 `income` | 4 | 支付宝“转账收款到余额宝” |
| 方向 `neutral`，类别 `expense` | 18 | 微信“零钱提现”、支付宝“账户存取-提现”（未完成配对） |

如果按“方向推导类别”，这 22 笔会掉进“未分类”，收入 570 → 566、支出 3860 → 3842、未分类 69 → 91，徽章与统计都会变。

所以 `flow_display` 必须持久化，前端不重新推导；旧库未填充的行沿用统计查询的兼容兜底。相关规则在 `classifyFlowDisplay()` 里（平台收益类判定、配对兜底）。

## 7. 变更清单

改这些字段时：

1. **加字段/改列名**
   - 改 `schema.ts`（列名与属性名同步）；
   - 新增迁移 `drizzle/000N_*.sql` + `drizzle/meta/_journal.json` 条目，**不要改历史迁移**（校验和会锁死）；
   - 需要回滚脚本放 `drizzle/rollback/`（不会被自动执行）。
2. **改枚举值**
   - 同步 `contracts.ts`、`flow-display.ts` 的标签表、设置页图标映射、导出版本号；
   - 迁移旧数据（参考 0004）。
3. **改分类规则**
   - 只允许使用原始字段（方向、原始类型、对方、说明、支付方式、备注）；
   - 规则变化会影响 `flow_display` 的历史值：`runReconciliation()` 会全表重算并覆盖，历史类别会随之改变，需评估统计口径。
4. **验收**
   - `tsc --noEmit`、`npm test`、`npm run build`；
   - 比对 `/api/statistics` 的收支与笔数、`/api/flow-displays` 的七类计数；
   - 版本化护栏测试 `tests/architecture.test.ts` 会扫描 `src/**/*.ts` 与 `src/**/*.tsx`，命中旧名即失败。

## 8. 废弃名清单

以下名字不应再出现（迁移文件与回滚脚本除外）：

```
source_type   flow_category   flowCategory   FlowCategory   flow-category
```

裸 `type` 出现在以下语义时同样禁止：账单原始分类、流水类别、收支方向。
