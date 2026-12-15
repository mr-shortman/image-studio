import type { ErrorCode } from "../contract/index.js";

const STATUS: Partial<Record<ErrorCode, number>> = {
  unauthorized: 401,
  "not-found": 404,
  "image-too-large": 413,
  busy: 503,
  "budget-exceeded": 429,
  internal: 500,
};

/** Fehler, dessen Code an den Client gehen darf. Alles andere wird zu "internal". */
export class StudioError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string = code, options?: ErrorOptions) {
    super(message, options);
    this.name = "StudioError";
    this.code = code;
  }
  get status(): number {
    return STATUS[this.code] ?? 400;
  }
}
