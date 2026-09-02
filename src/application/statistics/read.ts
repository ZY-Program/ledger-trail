import { projectStatistics } from "@/domain/ledger/statistics-projection";
import { readSnapshot } from "@/infrastructure/sqlite";
import { readStatisticsInput } from "@/infrastructure/sqlite/statistics/read";
import { ServiceError } from "@/application/errors";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validateFilters(filters: { currency?: string; from?: string; to?: string }): {
  currency: string;
  from?: string;
  to?: string;
} {
  const currency = (filters.currency ?? "CNY").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new ServiceError("STATISTICS_CURRENCY_INVALID", "统计币种必须是三个大写字母", 400);
  }
  if (filters.from && !ISO_DATE.test(filters.from)) {
    throw new ServiceError("STATISTICS_FROM_INVALID", "统计开始日期格式无效", 400);
  }
  if (filters.to && !ISO_DATE.test(filters.to)) {
    throw new ServiceError("STATISTICS_TO_INVALID", "统计结束日期格式无效", 400);
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new ServiceError("STATISTICS_RANGE_INVALID", "统计开始日期不能晚于结束日期", 400);
  }
  return { currency, from: filters.from || undefined, to: filters.to || undefined };
}

export function getStatistics(rawFilters: { currency?: string; from?: string; to?: string } = {}) {
  const filters = validateFilters(rawFilters);
  return readSnapshot(db => projectStatistics(readStatisticsInput(db, filters), filters));
}
