/** A problem the caller can understand and act on. Anything else is a bug and becomes a 500. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    /** What to do next. Written for people and for AI models. */
    readonly hint?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }

  toJSON() {
    return { code: this.code, message: this.message, ...(this.hint && { hint: this.hint }), ...(this.details && { details: this.details }) };
  }
}
