export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    /** Whether the message is the server's own, so its outcome is known. */
    readonly explained = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const UNREACHABLE = "Could not reach routekeeper. Check your connection and try again.";
export const UNEXPECTED = "Something went wrong. Try again.";
/** The usual reason is that the page and the server are not the same version. */
export const UNUSABLE = "The server sent an answer that this page cannot use. Reload the page and try again.";

/** "Try again in 40 seconds." from a Retry-After header, or null when there is none. */
export function retryText(header: string | null): string | null {
  const seconds = Math.ceil(Number(header ?? NaN));
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const [n, unit] = seconds < 60 ? [seconds, "second"] : [Math.ceil(seconds / 60), "minute"];
  return `Try again in ${n} ${unit}${n === 1 ? "" : "s"}.`;
}

/** The server's own sentence, or "" when the answer is not ours. */
export function detailOf(body: unknown): string {
  return typeof body === "object" && body !== null && "detail" in body && typeof body.detail === "string"
    ? body.detail.trim()
    : "";
}

/** The sentence to show for a failed request. `body` is the parsed answer, if it was JSON. */
export function errorMessage(body: unknown, retryAfter: string | null): string {
  const detail = detailOf(body);
  const retry = retryText(retryAfter);
  if (!retry) return detail || UNEXPECTED;
  // The exact wait replaces a vaguer "try again" from the server.
  const reason = detail.split(/(?<=[.!?])\s+/).filter((s) => s && !/try again/i.test(s));
  return [...(reason.length ? reason : ["The server is busy."]), retry].join(" ");
}

export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : UNEXPECTED;
}
