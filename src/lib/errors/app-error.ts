export type ErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "PERMISSION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VALIDATION_ERROR"
  | "DUPLICATE_RESOURCE"
  | "INVALID_STATUS_TRANSITION"
  | "MOQ_NOT_MET"
  | "CREDIT_LIMIT_EXCEEDED"
  | "ORDER_ALREADY_CONFIRMED"
  | "ORDER_ALREADY_CANCELLED"
  | "DISPATCH_QUANTITY_EXCEEDED"
  | "PAYMENT_ALREADY_PROCESSED"
  | "IDEMPOTENCY_CONFLICT"
  | "TRANSACTION_CONFLICT"
  | "RATE_LIMITED"
  | "BUSINESS_RULE_VIOLATION"
  | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  AUTHENTICATION_REQUIRED: 401,
  PERMISSION_DENIED: 403,
  RESOURCE_NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  DUPLICATE_RESOURCE: 409,
  INVALID_STATUS_TRANSITION: 422,
  MOQ_NOT_MET: 422,
  CREDIT_LIMIT_EXCEEDED: 422,
  ORDER_ALREADY_CONFIRMED: 409,
  ORDER_ALREADY_CANCELLED: 409,
  DISPATCH_QUANTITY_EXCEEDED: 422,
  PAYMENT_ALREADY_PROCESSED: 409,
  IDEMPOTENCY_CONFLICT: 409,
  TRANSACTION_CONFLICT: 409,
  RATE_LIMITED: 429,
  BUSINESS_RULE_VIOLATION: 422,
  INTERNAL_ERROR: 500,
};

export interface ErrorDetail {
  field?: string;
  message: string;
}

export class AppError extends Error {
  readonly statusCode: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = STATUS[code];
  }
}

export const notFound = (what: string) => new AppError("RESOURCE_NOT_FOUND", `${what} not found`);
export const forbidden = (message = "You do not have permission to perform this action") =>
  new AppError("PERMISSION_DENIED", message);
export const unauthenticated = () => new AppError("AUTHENTICATION_REQUIRED", "Authentication required");
export const businessRule = (message: string, details?: unknown) =>
  new AppError("BUSINESS_RULE_VIOLATION", message, details);
