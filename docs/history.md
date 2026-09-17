# 如何阅读这段 Git 历史

这是一个独立的 Git 仓库。第一条提交就可以打开账本。之后主线完成基础设施与产品用例，三个独立能力由不同协作会话在独立工作树完成，合并节点只整合，不混入新功能。

```sh
git log --graph --oneline --decorate --all
git log main --first-parent --oneline
git log --no-merges --format="%h %s%n%(trailers:key=Agent-Session)"
git diff mvp..agent/statement-formats --stat
```

## 从 MVP 分岔的工作分支

| 能力 | 分支尖端 | 主线合并 | 验收证据 |
| --- | --- | --- | --- |
| 六来源适配 | `agent/statement-formats` · `d97a444` | `8f7227c` | 合成多格式、多编码、拒绝与排除 |
| 归档编码 | `agent/archive-codecs` · `63abd89` | `76419b4` | v3 格式、实际 ZIP 内容、转义 |
| 纯对账 | `agent/reconciliation-rules` · `fa3b3d7` | `abfaa46` | 独立金额、顺序、卡号、候选与旧行为反例 |

分支根都是 `mvp`。每个能力分支只有一个非合并提交，提交尾注记录实际协作会话。规则会话意外终止时，已校验未提交现场并由原会话继续，同一分支重新通过检查后才合并。逐提交验证工作者也曾意外退出，主会话核查未开始的任务后重新启动并复核报告。独立审查者复现了跨账户重映射保留旧复核的问题，修复与反例见 `905ce4b`。

## 分段复验记录

下表为原始业务切片的逐提交检出结果。每行通过 TypeScript 与该提交当时已有的全部测试；各分支共享同一 MVP，测试数不是按提交相加的新用例数。

| 提交 | 单一意图 | 当时通过的测试 |
| --- | --- | ---: |
| `6605b0d` | feat(ledger): open a local SQLite ledger MVP | 1 |
| `b4981c7` | refactor(storage): verify and apply migrations under one writer lock | 3 |
| `b5a5827` | feat(workspace): give the local ledger a navigable workspace | 3 |
| `d97a444` | feat(import): preserve six statement formats | 10 |
| `63abd89` | feat(archive): extract version 3 archive codecs | 4 |
| `fa3b3d7` | feat(reconciliation): port pure matching rules to domain | 106 |
| `69eea23` | feat(reconciliation): persist matching proposals in an atomic run | 120 |
| `6b13a80` | feat(import): resume previews and commit evidence exactly once | 123 |
| `711fed0` | feat(reviews): persist audited decisions without stale state | 124 |
| `fd95098` | feat(transactions): project filtered ledger rows and bank counterparts | 124 |
| `a2d698a` | feat(statistics): compose double-entry projections from a stable snapshot | 129 |
| `2769d30` | feat(accounts): manage accounts without deleting ledger evidence | 130 |
| `2153d55` | feat(export): archive a consistent version 3 ledger snapshot | 130 |
| `8fcf64d` | feat(settings): gate atomic clearing behind local development opt-in | 132 |

业务闭环后的七个修复与交付工程提交也逐个检出、通过类型检查和测试：

- `3671f44`：136 项通过。
- `905ce4b`：138 项通过。
- `0a480e4`：150 项通过。
- `43080b8`：151 项通过。
- `df1e349`：151 项通过。
- `68980ee`：151 项通过。
- `d3a6e27`：155 项通过。

这些提交分别修复浏览器同源、账户重映射、金额和复核提示，然后加入独立打包、双副本差分和 CI。请把普通提交作为回退单元；合并节点只解释集成拓扑。

## 复验某一切片

```sh
git worktree add --detach ../billing-check mvp
cd ../billing-check
npm ci
npm run typecheck
npm test
```

可将 `mvp` 换成上表任一提交。工作树只用于验证，不接入真实数据。需要单独保留完整历史时使用 `git bundle create Billing-history.bundle --all`；克隆后 `git branch -a` 可看到远端协作分支。
