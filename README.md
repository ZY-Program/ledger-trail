# 清账 · 本地账本

独立项目：先验证可运行的本地 SQLite 账本，再按可验收的业务能力演进。

需 Node.js 22+。执行 `npm ci`、`npm test`、`npm run dev`，访问 `http://127.0.0.1:3000`。只绑定本机，首次访问创建 `data/ledger.db`；不要把原项目的数据库作为开发库。

见 [验收矩阵](docs/acceptance.md) 与 [字段命名](docs/naming.md)。
