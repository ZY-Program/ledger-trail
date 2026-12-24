# 账迹 · 本地账本

**LedgerTrail** 是一个本地优先的个人账本工具。账单原始证据留在本机，流水、复核与统计可追溯检查。

本地优先、单机使用。支持微信、支付宝、建设银行借记卡、工商银行借记卡及工商银行银联/VISA 信用卡；可导入 CSV、TXT、XLSX。保留原始证据，按支付顺序、提现充值、理财和银行互转对账；疑点进入人工复核，统计按复式口径去重。

## 直接使用

使用发布包时，完整解压到**新的可写目录**，Windows 双击 `start.cmd`，或进入解压目录执行 `node start.mjs`。需要 Node.js 22.16+，推荐 24。打开 <http://127.0.0.1:3000>。Ctrl+C 停止。程序默认新建空账本，不连接原项目；不要从压缩包里直接运行，也不要覆盖已有数据目录。

要复用旧账本，先阅读 [升级与回退](docs/operations.md)。**先备份，后在副本上升级；不要把原库指定为试验库。**

## 从源码运行

```sh
npm ci
npm run dev
```

开发和生产都只监听本机。部署在本机、无鉴权；不要对外转发端口。服务端使用 Node 内置 SQLite，部分版本会提示实验性模块。默认账本是 `data/ledger.db`，原件目录为 `data/imports/`。Windows 可用 `npm.cmd`。

| 页面 | 路径 | 功能 |
| --- | --- | --- |
| 总览 | `/` | 收支、资金趋势、覆盖率、最近流水 |
| 导入 | `/import` | 选择文件/目录、预览与账户映射、提交和重启恢复 |
| 待复核 | `/reviews` | 争议证据、候选分配、确认/拒绝/忽略、重跑 |
| 流水 | `/transactions` | 多条件筛选、分页、展开已折叠的银行对端 |
| 统计 | `/statistics` | 币种与时间窗口、分类、趋势、复式资金流向 |
| 账户与规则 | `/settings` | 账户维护、类别计数、内置规则说明、JSON/CSV 导出 |

## 如何验收

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run build
npm run package
npm run test:release
```

也可以先安装 Chromium，再执行 `npm run verify`。`npm start` 从源码生产构建启动；`npm run package` 产出 `dist/LedgerTrail.zip` 和校验文件。**验收脚本从 ZIP 解压后在临时目录运行，不使用开发服务或你的账本。** 需要数据差分时使用 [只读双副本流程](docs/operations.md#差分验收)。

## 导航

- [演进历史与分支](docs/history.md)：从 `mvp` 看并行能力及业务切片；每次合并保留分支拓扑。
- [验收矩阵](docs/acceptance.md) · [运行与回退](docs/operations.md) · [领域命名](docs/naming.md)。
- [维护者指南](AGENTS.md) · [状态与边界](docs/architecture.md) · [验收记录](docs/verification.md)。
- [SQLite 迁移约束](src/infrastructure/sqlite/README.md) · [导入与恢复](src/application/imports/README.md) · [对账编排](src/application/reconciliation/README.md)。

### 明确边界

预览会在本机 SQLite 暂存原件与解析结果，不写业务流水；过期后不可提交，下一次预览会清理过期暂存。提交回执可重放一天。生产模式始终禁止开发清空。清空只清业务数据，不会替你删除原件。旧版内置分类逻辑继续生效，不提供自定义规则与商户别名。
