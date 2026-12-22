export function getAuthToken(): string {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || "";
}

export async function fetchAuth(url: string, opts: RequestInit = {}) {
  const token = getAuthToken();
  const headers = new Headers(opts.headers);
  if (!headers.has("Content-Type") && !(opts.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    const existingAuth = (headers.get("Authorization") || "").trim();
    if (!existingAuth || existingAuth === "Bearer" || existingAuth === "Bearer null" || existingAuth === "Bearer undefined") {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }
  const res = await fetch(url, {
    ...opts,
    headers,
  });
  if (res.status === 401 && typeof window !== "undefined" && !url.includes("/auth/login") && !url.includes("/auth/verify-supervisor")) {
    window.dispatchEvent(new CustomEvent("pos-auth-expired"));
  }
  return res;
}

export async function apiGet<T = any>(url: string): Promise<T> {
  const res = await fetchAuth(url);
  if (!res.ok) {
    const errorText = await res.text().catch(() => "Unknown network error");
    throw new Error(errorText || `Request failed with status ${res.status}`);
  }
  return res.json();
}

export async function apiPost<T = any>(url: string, body: any): Promise<T> {
  const res = await fetchAuth(url, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errorText = await res.text().catch(() => "Unknown network error");
    throw new Error(errorText || `Request failed with status ${res.status}`);
  }
  return res.json();
}

export async function apiPut<T = any>(url: string, body: any): Promise<T> {
  const res = await fetchAuth(url, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errorText = await res.text().catch(() => "Unknown network error");
    throw new Error(errorText || `Request failed with status ${res.status}`);
  }
  return res.json();
}

export async function apiDelete(url: string): Promise<void> {
  const res = await fetchAuth(url, {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 204) {
    const errorText = await res.text().catch(() => "Unknown network error");
    throw new Error(errorText || `Request failed with status ${res.status}`);
  }
}
