import { ApiError, errorMessage, isAbort, UNEXPECTED, UNREACHABLE } from "./errors";
import type { Comparison, RidePage, RideSource, RouteSummary, Session } from "./types";

export const LOGIN_URL = "/api/rwgps/login";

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
    throw new ApiError(errorMessage(body, response.headers.get("Retry-After")), response.status);
  }
  return response;
}

async function getJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await send(path, init);
  try {
    return (await response.json()) as T;
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiError(UNEXPECTED, response.status);
  }
}

export const getSession = (signal?: AbortSignal) => getJson<Session>("/api/session", { signal });

export const getRoute = (id: string, signal?: AbortSignal) =>
  getJson<RouteSummary>(`/api/routes/${encodeURIComponent(id)}`, { signal });

export const getRides = (page: number, signal?: AbortSignal) =>
  getJson<RidePage>(`/api/rides?page=${page}`, { signal });

export async function logout(): Promise<void> {
  await send("/api/rwgps/logout", { method: "POST" });
}

export function compare(routeId: string, ride: RideSource, signal?: AbortSignal): Promise<Comparison> {
  const form = new FormData();
  form.append("route", routeId);
  if ("trip" in ride) form.append("trip", ride.trip);
  else for (const file of ride.files) form.append("files", file, file.name);
  return getJson<Comparison>("/api/compare", { method: "POST", body: form, signal });
}
