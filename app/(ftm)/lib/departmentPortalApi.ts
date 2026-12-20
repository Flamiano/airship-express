"use client";

let renewal: Promise<Response> | null = null;

// The session stays in HTTP-only cookies; renew once when concurrent polls expire.
export async function portalFetch(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, { ...init, credentials: "same-origin", cache: "no-store" });
  if (response.status !== 401 || init?.method === "DELETE" || (input.endsWith("/auth") && init?.method === "POST")) return response;
  if (!renewal) renewal = fetch("/api/delivery-portal/auth", { method: "PATCH", credentials: "same-origin" }).finally(() => { renewal = null; });
  const renewed = await renewal;
  return renewed.ok ? fetch(input, { ...init, credentials: "same-origin", cache: "no-store" }) : response;
}
