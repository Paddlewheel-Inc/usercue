export interface UserCueErrorDetails {
  status: number;
  code?: string | null;
  body?: unknown;
  retryAfter?: number | null;
  method: string;
  url: string;
  cause?: unknown;
}

export class UserCueError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly body: unknown;
  readonly retryAfter: number | null;
  readonly method: string;
  readonly url: string;

  constructor(message: string, details: UserCueErrorDetails) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "UserCueError";
    this.status = details.status;
    this.code = details.code ?? null;
    this.body = details.body;
    this.retryAfter = details.retryAfter ?? null;
    this.method = details.method;
    this.url = details.url;
  }
}

export function errorMessage(body: unknown, status: number, statusText: string): string {
  if (body && typeof body === "object") {
    const record = body as { error?: unknown; issues?: unknown };
    if (typeof record.error === "string" && record.error) return record.error;
    if (Array.isArray(record.issues)) {
      const messages = record.issues.flatMap((issue) =>
        issue && typeof issue.message === "string" ? [issue.message] : [],
      );
      if (messages.length) return messages.join("; ");
    }
  }
  if (typeof body === "string" && body.trim() && !body.trimStart().startsWith("<")) {
    return body.trim().slice(0, 300);
  }
  return statusText ? `HTTP ${status} ${statusText}` : `HTTP ${status}`;
}

export function errorCode(body: unknown): string | null {
  if (body && typeof body === "object") {
    const code = (body as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return null;
}
