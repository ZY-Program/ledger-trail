# D01 · 依赖维护

锁文件安装后，六种来源的识别、首张工作表的日期和公式结果、迁移校验都应保持原有行为。工行 VISA 合成样例中的 11.20 美元应记为 1120 分。初始锁文件的审计报告标记了 20 个包，其中 2 个严重、9 个高危、9 个中危。强制修复建议把 ExcelJS 降到 1.7.0，会失去已有版本的兼容性保障。

## 升级范围

- 直接固定 [Next.js 16.5.3](https://registry.npmjs.org/next/16.5.3)、[Zod 4.6.7](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) 和 [Vitest 4.1.12](https://github.com/advisories/GHSA-qxg6-89mg-rqv8)。[Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) 跟随 Vitest 更新。锁文件中的两条 `brace-expansion` 依赖分别保留 1.x 和 2.x。
- 项目脚本没有调用 `drizzle-kit`，仓库也没有它的配置或生成步骤。移除这个开发工具及其旧版加载器，保留 `drizzle-orm`、SQL 文件、journal 和[运行时迁移校验](../src/infrastructure/sqlite/README.md)。
- [ExcelJS 4.4.0](https://registry.npmjs.org/exceljs/4.4.0) 声明的两个范围均不包含修复版本。在 `overrides.exceljs` 内固定 [unzipper 0.12.5](https://github.com/advisories/GHSA-2756-j7rr-9464) 和 [uuid 11.1.1](https://github.com/advisories/GHSA-w5hq-g745-h8pq)。以后升级 ExcelJS 时，如果其声明的范围已能解析到修复版本，移除相应覆盖并重新生成锁文件。

## 回归入口

升级后第一次生产构建在 `unzipper` 的可选 S3 入口失败。服务端通过 `serverExternalPackages` 加载 ExcelJS，由 Node 在使用时解析这个库。发布包包含工作簿读取依赖，账单导入不调用 S3。运行 `npm run test:release` 会在解压后的服务上传合成 XLSX，验证预览、提交及美元统计，防止只在源码环境能用。

账单导入通过 `workbook.xlsx.load` 在内存中读取文件。这条路径使用 JSZip，单靠导入成功无法验证上述两个覆盖。[兼容性测试](../tests/dependency-maintenance.test.ts) 额外生成带数据条的合成工作簿，触发 `uuid.v4`，再经 ExcelJS 的流式读取器调用 `unzipper`，核对列名和数值。

```sh
npm ci --no-audit
npm test -- tests/dependency-maintenance.test.ts tests/statement-formats.test.ts tests/migrations.test.ts
npm run typecheck
npm test
```

复查既有告警时，按包名逐一核对锁文件的全部安装路径，包括嵌套版本。对仅因下游依赖而被标记的包，检查实际解析的下游版本。基线报告中的 76 条独立公告在更新后均未命中其记录的受影响范围。这个结果只覆盖基线报告，新增公告需要另行审计。
