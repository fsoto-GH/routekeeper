import { vi } from "vitest";

type Answer = () => Response | Promise<Response>;

/** What the server says, by path. Tests can replace an entry at any time. */
export const answers: Record<string, Answer> = {};
export const calls: { path: string; init?: RequestInit }[] = [];

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

export const session = (s: object) => () => json({ can_connect: true, connected: false, name: null, ...s });

/** Replaces fetch. A path without an answer behaves like a lost connection. */
export function startMockApi(start: Record<string, Answer>): void {
  calls.length = 0;
  for (const path of Object.keys(answers)) delete answers[path];
  Object.assign(answers, start);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    const answer = answers[path];
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      if (answer) Promise.resolve(answer()).then(resolve);
      else reject(new TypeError(`no answer for ${path}`));
    });
  });
}
