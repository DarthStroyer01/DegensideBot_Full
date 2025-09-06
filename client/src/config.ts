export const config = {
  API_BASE_URL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
  WS_URL: import.meta.env.VITE_WS_URL || 'ws://localhost:5000/ws',
  DATASOURCE: (import.meta.env.VITE_DATASOURCE as 'MOCK' | 'REAL') || 'REAL',
  DEXSCREENER_BASE: import.meta.env.VITE_DEXSCREENER_BASE || 'https://api.dexscreener.com',
} as const;
