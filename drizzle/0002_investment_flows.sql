UPDATE `import_batches`
SET `valid_rows` = MAX(0, `valid_rows` - COALESCE((
  SELECT COUNT(*)
  FROM `raw_rows` rr
  JOIN `import_files` inf ON inf.id = rr.import_file_id
  JOIN `source_transaction_evidence` ste ON ste.raw_row_id = rr.id
  JOIN `source_transactions` st ON st.id = ste.source_transaction_id
  WHERE inf.batch_id = import_batches.id
    AND st.source = 'alipay'
    AND st.source_type = '投资理财'
    AND st.description GLOB '余额宝-????.??.??-收益发放'
    AND NOT EXISTS (
      SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = st.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = st.id
    )
), 0))
WHERE EXISTS (
  SELECT 1
  FROM `raw_rows` rr
  JOIN `import_files` inf ON inf.id = rr.import_file_id
  JOIN `source_transaction_evidence` ste ON ste.raw_row_id = rr.id
  JOIN `source_transactions` st ON st.id = ste.source_transaction_id
  WHERE inf.batch_id = import_batches.id
    AND st.source = 'alipay'
    AND st.source_type = '投资理财'
    AND st.description GLOB '余额宝-????.??.??-收益发放'
    AND NOT EXISTS (
      SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = st.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = st.id
    )
);
--> statement-breakpoint
UPDATE `import_files`
SET `valid_rows` = MAX(0, `valid_rows` - COALESCE((
  SELECT COUNT(*)
  FROM `raw_rows` rr
  JOIN `source_transaction_evidence` ste ON ste.raw_row_id = rr.id
  JOIN `source_transactions` st ON st.id = ste.source_transaction_id
  WHERE rr.import_file_id = import_files.id
    AND st.source = 'alipay'
    AND st.source_type = '投资理财'
    AND st.description GLOB '余额宝-????.??.??-收益发放'
    AND NOT EXISTS (
      SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = st.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = st.id
    )
), 0))
WHERE EXISTS (
  SELECT 1
  FROM `raw_rows` rr
  JOIN `source_transaction_evidence` ste ON ste.raw_row_id = rr.id
  JOIN `source_transactions` st ON st.id = ste.source_transaction_id
  WHERE rr.import_file_id = import_files.id
    AND st.source = 'alipay'
    AND st.source_type = '投资理财'
    AND st.description GLOB '余额宝-????.??.??-收益发放'
    AND NOT EXISTS (
      SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = st.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = st.id
    )
);
--> statement-breakpoint
UPDATE `raw_rows`
SET `parse_status` = 'excluded',
    `issue` = '余额宝每日收益已按导入策略剔除，不生成标准流水'
WHERE id IN (
  SELECT ste.raw_row_id
  FROM `source_transaction_evidence` ste
  JOIN `source_transactions` st ON st.id = ste.source_transaction_id
  WHERE st.source = 'alipay'
    AND st.source_type = '投资理财'
    AND st.description GLOB '余额宝-????.??.??-收益发放'
    AND NOT EXISTS (
      SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = st.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = st.id
    )
);
--> statement-breakpoint
DELETE FROM `source_transactions`
WHERE source = 'alipay'
  AND source_type = '投资理财'
  AND description GLOB '余额宝-????.??.??-收益发放'
  AND NOT EXISTS (
    SELECT 1 FROM `ordered_reconciliation_members` orm WHERE orm.source_transaction_id = source_transactions.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM `event_transactions` et WHERE et.source_transaction_id = source_transactions.id
  );
--> statement-breakpoint
UPDATE `source_transactions`
SET `flow_category` = 'investment_in'
WHERE (source = 'wechat' AND source_type = '转入零钱通-来自零钱' AND payment_method = '零钱')
   OR (source = 'alipay' AND description IN ('余额宝-自动转入', '余额宝-单次转入') AND payment_method IN ('余额', '账户余额'));
--> statement-breakpoint
UPDATE `source_transactions`
SET `flow_category` = 'investment_out'
WHERE (source = 'wechat' AND source_type = '零钱通转出-到零钱' AND payment_method = '零钱通')
   OR (source = 'alipay' AND description = '余额宝-转出到余额' AND payment_method = '余额');
