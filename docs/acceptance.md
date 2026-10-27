# 验收矩阵

每一切片需有可运行证据；以下 ID 关联提交、测试与交付记录。

| ID | 可观察预期 |
| --- | --- |
| M01 | 空库迁移后读取账户和流水；重开数值不漂移。 |
| I01 | 六种来源可识别；支持 CSV/TXT/XLSX 和既有编码；错误和排除有反馈。 |
| I02 | 预览不写业务表；提交保留证据；重复文件不重复记账；证据变化保留旧行并重新复核。 |
| R01 | 序列、提现/充值、理财、银行转账可分别验证；多候选不猜测。 |
| R02 | 确认/拒绝/忽略可持久并在重跑后保留；来源变化可追溯。 |
| Q01 | 流水支持筛选与折叠，统计保持复式口径并可差分复核。 |
| A01 | 账户管理、版本 3 JSON 和 ZIP；生产禁止开发重置。 |
| S01 | 提交失败无半批账；重试、重启有明示状态和恢复方式。 |
| V01 | 锁文件安装、类型检查、分层测试、构建、六页与真实制品验收可重复。 |
| C01 | 临时副本验证历史迁移和既有数据，不写原库、不提交真实账单。 |

## 验收证据与回归入口

| ID | 持续运行的证据 | 重点反例 |
| --- | --- | --- |
| M01 | `tests/open-ledger.test.ts`、`tests/migrations.test.ts` | 迁移缺失、校验和变化、执行中断 |
| I01 | `tests/statement-formats.test.ts`、`tests/money.test.ts` | 错误表头、错误引号、非法金额、只排除不计账 |
| I02 / S01 | `tests/import-workflow.test.ts`、`tests/remapping.test.ts`、`tests/import-evidence.test.ts` | 回执故障、过期、重复/不同映射、归档账户、来源变化 |
| R01 | `tests/reconciliation/` | 顺序冲突、无唯一候选、重复、费率边界、旧策略反例 |
| R02 | `tests/reviews.test.ts`、`tests/remapping.test.ts`、`tests/review-issue.test.ts` | 不完整确认、二次决策、重映射作废及旧提示 |
| Q01 | `tests/read-projections.test.ts`、`tests/statistics.test.ts` | 退款抵支出、折叠银行行仍可搜索、空区间 |
| A01 | `tests/accounts.test.ts`、`tests/archive-codec.test.ts`、`tests/reset.test.ts` | 归档保留引用、CSV 边界、生产拒绝与清空回滚 |
| V01 | `scripts/verify-release.mjs`、`tests/local-writes.test.ts`、`.github/workflows/quality.yml` | 浏览器真实写入、重启两次、跨站误入、ZIP 文件清单 |
| C01 | `scripts/compatibility.mjs` | 双副本比较、完整分页、CSV 字节、两轮重算和读模型稳定性 |

## 十项交付约束

1. 需求有 ID、外部结果与反例；2. 从可运行的 `mvp` 开始逐项验证；3. 四个边界与明确状态所有者；4. 模块说明与命名规范就近维护。
5. 普通提交只承载一个意图，合并节点只集成，回退见运行指南；6. 领域、存储、接口、浏览器与 CI 分层；7. 合成预期与历史差分互补，保留反例。
8. 回执、原件发布与重置分别有中断策略；9. 实际验收从 ZIP 解压，历史库只读建副本；10. 生产和独立审查发现的问题以测试与修复提交闭环。

## v1.0.0 后的验收增量

以下结果以独立合成输入为准。旧版的错误输出用于复现，不作为新版本期望。运行 `npm run test:domain` 验证纯匹配与金额投影，`npm run test:integration` 覆盖应用、存储及下列连续写入场景，`npm test` 另含架构、工具与展示检查。

| ID | 必须满足的结果 | v1.0.0 反例或验证缺口 |
| --- | --- | --- |
| R03 | 人工确认 1 元银行卡消费后，补导同日同卡同平台 2 元消费和扣款。原确认保持可追溯，重算后 2 笔、300 分、覆盖率 100%。不能唯一对应的新证据进入复核。 | 3 笔、500 分、覆盖率 50%，待复核为零。 |
| R04 | 100 元提现人工确认后归档对应银行卡并重算，仍是提现，支出 0 分。自动配对的 1 元银行卡消费在归档与恢复后重算仍为一笔、100 分、100% 覆盖。 | 仍显示确认却被计入 10000 分支出。顺序消费被计为两笔、200 分。 |
| R05 | 100 元提现在 99.90 和 100 元中人工选定前者，再补导 99.90 元提现，原选择有效，新组不得占用已有到账。 | 两组共用一笔到账。 |
| U01 | 提现、充值、理财的多候选提示可读，正常原文保留，历史证据不被展示逻辑修改。 | 混有数字和费率的问号提示原样显示。 |
| Q02 | 复核组的金额汇总由业务层提供，页面只格式化。 | 页面自行累加流水。 |
| M02 | 两笔安全整数分 4503599627370496 和 4503599627370497 合计超界时明确拒绝，不能静默舍入，既有合法金额不变。 | 旧统计少 1 分。 |
| V02 | 对真实解压包运行连续写入反例，保留原有 18 组读模型、CSV 和两轮重算差分。 | 只验历史快照无法覆盖后续操作。 |
| V03 | 按运行环境记录可复查的 CI 结果，明确列出尚未执行的组合，禁止将失败构建当成已验收制品。 | 工作流配置不能证明远端执行成功。 |

复审新增的 R02 反例也纳入闭环。已确认的 100 元提现改为 200 元且不再有有效候选时，原组应保持 `source_changed` 待复核，旧候选和分配应清除，原确认与失效审计应保留。补齐有效到账后可重新确认。

| ID | 本次回归入口 |
| --- | --- |
| R03 | `tests/ordered-evidence.test.ts`，人工确认、拒绝、忽略后的补导，来源更正及重复重算 |
| R04 / R05 / R02 | `tests/pair-ownership.test.ts`、`tests/reconciliation/confirmed-pair-allocation.test.ts`，归档、独占、释放和无候选的来源变化 |
| U01 | `tests/review-issue.test.ts`，使用真实匹配器生成混有数量与费率的旧提示 |
| Q02 | `tests/review-queue.test.ts`，独立金额、最大安全分、非法金额和默认接口兼容 |
| M02 | `tests/statistics-money*.test.ts`、`tests/import-money.test.ts`、`tests/money.test.ts`，安全聚合、422 和精确显示。`tests/ordered-money.test.ts` 与 `tests/reconciliation/ordered-money.test.ts` 覆盖同时扣款、失败回滚和边界恢复 |
| D01 | `tests/dependency-maintenance.test.ts`、`scripts/lib/release-scenarios.mjs`，条件格式、流式读取及制品双表 XLSX 导入，首表为 1120 美分 |
| C01 | `tests/compatibility-launch.test.ts`，旧版构建必须使用自己的框架，避免新版查找不存在的清单 |
| V02 | `tests/release-scenarios.test.ts`、`scripts/lib/release-scenarios.mjs`，实际解压包的连续写入 |
| V03 | `tests/ci-verification.test.ts`，失败制品、未执行状态、信号与后代进程清理 |
