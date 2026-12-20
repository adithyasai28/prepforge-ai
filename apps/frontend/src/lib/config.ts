const isLocalDevelopment =
  typeof window !== "undefined" &&
  ["localhost", "127.0.0.1"].includes(window.location.hostname);

export const BACKEND_URL = isLocalDevelopment
  ? "http://localhost:3001"
  : "";

export const WS_BACKEND_URL = isLocalDevelopment
  ? "ws://localhost:3001"
  : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;