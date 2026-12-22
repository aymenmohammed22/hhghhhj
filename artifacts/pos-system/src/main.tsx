import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";

// Gracefully suppress benign Vite HMR WebSocket closed notices in sandboxed preview / dev mode
if (typeof window !== "undefined") {
  window.addEventListener("unhandledrejection", (event) => {
    if (
      event.reason &&
      (String(event.reason).includes("WebSocket") ||
        String(event.reason?.message).includes("WebSocket"))
    ) {
      event.preventDefault();
    }
  });
}

if (typeof window !== "undefined") {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("auth_token") || params.get("token");
    if (urlToken && urlToken.trim()) {
      const cleanToken = urlToken.trim();
      sessionStorage.setItem("pos_token", cleanToken);
      localStorage.setItem("pos_token", cleanToken);
    } else {
      const sessionToken = sessionStorage.getItem("pos_token");
      const localToken = localStorage.getItem("pos_token");
      if (sessionToken) {
        localStorage.setItem("pos_token", sessionToken);
      } else if (localToken) {
        sessionStorage.setItem("pos_token", localToken);
      }
    }
  } catch (e) {}
}

setBaseUrl("");

setAuthTokenGetter(() => {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token");
});

if (typeof window !== "undefined" && typeof window.fetch === "function") {
  try {
    const originalFetch = window.fetch.bind(window);
    const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      let nextInit = init;
      let isApi = false;
      let isAuthPublic = false;
      try {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        isApi = urlStr.startsWith("/api/") || urlStr.startsWith(window.location.origin + "/api/");
        isAuthPublic = urlStr.includes("/api/auth/login") || urlStr.includes("/api/auth/verify-supervisor");
        if (isApi && !isAuthPublic) {
          const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token");
          if (token) {
            const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
            const existingAuth = (headers.get("Authorization") || "").trim();
            const isEmptyAuth =
              !existingAuth ||
              existingAuth === "Bearer" ||
              existingAuth === "Bearer null" ||
              existingAuth === "Bearer undefined";
            if (isEmptyAuth) {
              headers.set("Authorization", `Bearer ${token}`);
              nextInit = { ...init, headers };
            }
          }
        }
      } catch {}
      const response = await originalFetch(input, nextInit);
      if (isApi && !isAuthPublic && response.status === 401) {
        try {
          window.dispatchEvent(new CustomEvent("pos-auth-expired"));
        } catch {}
      }
      return response;
    };

    const ownDesc = Object.getOwnPropertyDescriptor(window, "fetch");
    const protoDesc = !ownDesc ? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window) || {}, "fetch") : undefined;
    const desc = ownDesc || protoDesc;
    if (!desc || desc.configurable) {
      Object.defineProperty(window, "fetch", {
        value: wrappedFetch,
        writable: true,
        configurable: true,
        enumerable: desc ? desc.enumerable : true,
      });
    } else if (desc.writable) {
      (window as any).fetch = wrappedFetch;
    }
  } catch {}
}

const root = document.getElementById("root");
if (root) {
  root.setAttribute("dir", "rtl");
}

createRoot(root!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
