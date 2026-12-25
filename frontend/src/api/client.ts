import { ApiError, detailOf, errorMessage, isAbort, UNEXPECTED, UNREACHABLE, UNUSABLE } from "./errors";
import * as shapes from "./shapes";
import type { Changes, Comparison, Copy, CopyRequest, CuesRequest, RidePage, RideSource, RouteSummary, Session } from "./types";

export const LOGIN_URL = "/api/rwgps/login";
/** Signing in beside this page, so that what is on it is not lost. */
export const LOGIN_TAB_URL = "/api/rwgps/login?tab=1";

async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiError(UNREACHABLE, 0);
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new ApiError(errorMessage(body, response.headers.get("Retry-After")), response.status, detailOf(body) !== "");
  }
  return response;
}

/** The answer, once it is known to have what T says. */
async function getJson<T>(path: string, shape: shapes.Shape, init: RequestInit = {}): Promise<T> {
  const response = await send(path, init);
  let body: unknown;
  try {
    body = await response.json();
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiError(UNEXPECTED, response.status);
  }
  if (!usable(path, shape, body)) throw new ApiError(UNUSABLE, response.status);
  return body as T;
}

function usable(path: string, shape: shapes.Shape, body: unknown): boolean {
  const wrong = shape(body);
  if (wrong !== null) console.error(`Unexpected answer from ${path.split("?")[0]}: ${wrong || "all of it"}`);
  return wrong === null;
}

export const getSession = (signal?: AbortSignal) => getJson<Session>("/api/session", shapes.session, { signal });

export const getRoute = (id: string, signal?: AbortSignal) =>
  getJson<RouteSummary>(`/api/routes/${encodeURIComponent(id)}`, shapes.route, { signal });

/** `name` finds rides with that text in their name. */
export const getRides = (page: number, name: string, signal?: AbortSignal) =>
  getJson<RidePage>(`/api/rides?page=${page}${name && `&name=${encodeURIComponent(name)}`}`, shapes.ridePage, { signal });

export async function logout(): Promise<void> {
  await send("/api/rwgps/logout", { method: "POST" });
}

export function compare(routeId: string, ride: RideSource, signal?: AbortSignal): Promise<Comparison> {
  const form = new FormData();
  form.append("route", routeId);
  if ("trip" in ride) form.append("trip", ride.trip);
  else for (const file of ride.files) form.append("files", file, file.name);
  return getJson<Comparison>("/api/compare", shapes.comparison, { method: "POST", body: form, signal });
}

/** What differs between a copy and its original. The copy says which route that is, unless `original` does. */
export const getChanges = (copyId: string, original: string | null, signal?: AbortSignal) =>
  getJson<Changes>(`/api/changes/${encodeURIComponent(copyId)}${original ? `?original=${encodeURIComponent(original)}` : ""}`, shapes.changes, { signal });

const postJson = <T>(path: string, body: object, shape: shapes.Shape) =>
  getJson<T>(path, shape, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Makes a new route on RideWithGPS. It cannot be undone or cancelled, so there is no signal. */
export const createCopy = (request: CopyRequest) => postJson<Copy>("/api/copy", request, shapes.copy);

/** Changes cues of a copy on RideWithGPS. `changes` is null when it was saved but could not be read again. */
export async function saveCues(request: CuesRequest): Promise<{ changes: Changes | null }> {
  const { changes } = await postJson<{ changes: Changes | null }>("/api/cues", request, shapes.saved);
  return { changes: changes && usable("/api/cues", shapes.changes, changes) ? changes : null };
}
