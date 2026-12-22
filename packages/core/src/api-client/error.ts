export class ApiError extends Error {
  readonly code?: string;
  /** The answer's JSON, for what an error carries besides its message (an organisation request's look-alikes). */
  readonly details?: Record<string, unknown>;

  constructor(
    public readonly status: number,
    body: string,
    /** Said instead of the server's message (a 429's, in the reader's language). */
    message?: string,
  ) {
    const parsed = parseErrorBody(body);
    super(message ?? parsed.message ?? body);
    this.name = "ApiError";
    this.code = parsed.code;
    this.details = parsed.details;
  }
}

function parseErrorBody(body: string): { message?: string; code?: string; details?: Record<string, unknown> } {
  try {
    const json = JSON.parse(body) as { message?: unknown; code?: unknown };
    const message = Array.isArray(json.message) ? json.message.join(", ") : json.message;
    return {
      message: typeof message === "string" ? message : undefined,
      code: typeof json.code === "string" ? json.code : undefined,
      details: json && typeof json === "object" ? (json as Record<string, unknown>) : undefined,
    };
  } catch {
    return {};
  }
}
