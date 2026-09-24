import { MinorRangeError } from "@/domain/ledger/money";

export class ServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function asServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  if (error instanceof MinorRangeError) return new ServiceError("MONEY_OUT_OF_RANGE", error.message, 422);
  return new ServiceError("INTERNAL_ERROR", error instanceof Error ? error.message : "未知错误", 500);
}
