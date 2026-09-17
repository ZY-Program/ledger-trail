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
