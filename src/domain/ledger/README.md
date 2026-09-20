# 金额与统计投影

金额输入、计算结果及接口字段都使用安全整数分。`parseMinor` 在导入边界转换十进制原文，`addMinor` 检查两个操作数及结果。汇总越界抛出 `MinorRangeError`，应用错误转换为 `MONEY_OUT_OF_RANGE` 和 HTTP 422。统计不截断、不钳位，也不写回已有流水。缩小日期或币种范围可以读取范围内的合法结果。

统计中的收入、毛支出、退款、净支出、结余、分类、趋势、资金流及未匹配金额都必须经过安全加法。正负两端使用同一范围。退款抵减支出及独立资金流的口径保持不变。

`formatMoney` 先以十进制分生成精确金额，再组合 `Intl.NumberFormat` 的币种、分组及小数部分，避免安全整数分在除以 100 时丢失一分钱。各币种小数位沿用 Intl 约定。

M02 的独立边界为 `4503599627370496 + 4503599627370497 = 9007199254740993` 分，必须拒绝。相邻的合法合计 `9007199254740991` 分必须保持精确。回归入口包括 `tests/money.test.ts`、`tests/statistics-money.test.ts`、`tests/statistics-money-projection.test.ts` 和 `tests/import-money.test.ts`。全部样本为合成数据。
