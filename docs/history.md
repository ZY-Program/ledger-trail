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

## v1.0.0 之后如何并行修正账本

从 `d402e08` 的验收反例出发，金额、提示、顺序证据、对端归属和 CI 记录可以并行。制品连续写入测试需要真实的补导、归档和占用行为，因此从已集成三项对账修复的 `d59b2d6` 分出。后面又从 `3eae904` 并行开展同时扣款和依赖升级。查看具体修改时，沿第二父提交回到对应工作分支。

| 需求与职责 | 工作分支 | 分出点 | 普通提交，按先后排序 | 合并 |
| --- | --- | --- | --- | --- |
| M02 分值聚合与展示 | `codex/money-precision` | `d402e08` | `d06ff4e` | `7397341` |
| U01 历史复核提示 | `codex/review-copy` | `d402e08` | `2bcd61c` | `729eee8` |
| R03 同日补导 | `codex/ordered-evidence` | `d402e08` | `cfd03f4` | `07a60c1` |
| R04 归档、R05 占用、R02 失效 | `codex/pair-ownership` | `d402e08` | `5b70a40`、`705471f`、`771fc7c` | `d59b2d6` |
| V03 分环境验收记录 | `codex/verification-records` | `d402e08` | `e274db4` | `57efd4a` |
| V02 制品连续写入 | `codex/release-scenarios` | `d59b2d6` | `430171b` | `3eae904` |
| M02 同时扣款 | `codex/ordered-money` | `3eae904` | `8f6f3e3` | `feaedfc` |
| V03 取消后停止写入 | `codex/ci-cancellation-stability` | `feaedfc` | `26071ab` | `179d601` |
| D01 依赖与工作簿 | `codex/dependency-maintenance` | `3eae904` | `82eea31` | `f39e6c1` |
| V03 报告原子替换 | `codex/verification-publish` | `67636b5` | `9817503` | `af4169c` |

其中 `d59b2d6` 只手工整合了对账 README 的两段说明。主线单独实现 Q02 复核金额投影（`ceffa0a`）。可从 `Agent-Session` 查看有会话记录的协作提交，从 `Reviewed-by-session` 查看复审来源。部分早期提交只保留工作分支和变更说明。

```sh
git log --graph --decorate --oneline v1.0.0..main
git log --reverse --no-merges --oneline d59b2d6^1..d59b2d6^2
git show --remerge-diff d59b2d6
git log --format="%h %s%n%(trailers:key=Agent-Session,key=Reviewed-by-session)" --no-merges
```

### 分支切分与测试依赖

逐提交复验发现，连续写入分支在需求提交上运行时有四项失败，合并后才通过。把相同测试放在它依赖的实现之后，`430171b` 自身通过 207 项。重新检出 `3eae904` 和 `bebe39c` 时，首轮分别通过 217/219、218/219，复跑均通过 219/219。取消测试把请求取消前的写入误判为残留副作用的反例见 [V03](../scripts/ci/README.md)，架构检查重复读取文件导致的超时由 `4db7f1e` 修正。这些复跑只验证对应切片。

后续主线先修复新复核组的可读提示（`0f1fa5f`），再以独立提交验证浏览器复核（`7f38a0e`）、独立包工作簿导入（`1592584`）、跨批次金额越界（`202143f`）和旧版构建启动（`f3c81d7`）。复审又发现银行卡归档后自动顺序消费可能重复记账，`67636b5` 一并补齐应用回归和真实制品反例。每个发现都有可独立回退的提交。

### 收尾复验

两条修复分支在匹配各自锁文件的独立克隆上重新验收，`26071ab` 通过 228 项，`82eea31` 通过 220 项。下表为其后主线逐次独立检出的结果。类型检查均通过，未跳过用例。

| 提交 | 通过数 | 提交 | 通过数 | 提交 | 通过数 |
| --- | ---: | --- | ---: | --- | ---: |
| `f39e6c1` | 229 | `0f1fa5f` | 230 | `4db7f1e` | 230 |
| `1e5d77a` | 230 | `7f38a0e` | 231 | `1592584` | 232 |
| `202143f` | 233 | `f3c81d7` | 234 | `68ea05e` | 234 |

`0f1fa5f` 首轮旧字段扫描耗时 7973 毫秒，超过 5000 毫秒限时，通过 229/230。表内记录的是相同命令和限时下重新检出的结果。下一提交 `4db7f1e` 改为每个文件只读一次，首轮即通过。发布前复核又发现 Windows 报告文件被临时占用，独立分支补上有界重试和永久失败反例，再由主线合并。两套环境的最终结果见[验收记录](verification.md)。

## 复验某一切片

```sh
git worktree add --detach ../billing-check mvp
cd ../billing-check
npm ci
npm run typecheck
npm test
```

可将 `mvp` 换成上表任一提交。工作树只用于验证，不接入真实数据。需要单独保留完整历史时使用 `git bundle create Billing-history.bundle --all`；克隆后 `git branch -a` 可看到远端协作分支。
