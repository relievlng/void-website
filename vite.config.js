import { defineConfig } from 'vite';

// In dev, send backend routes to a running backend so plans, sign-in and checkout work.
// Defaults to the live site; set VOID_API=http://127.0.0.1:8090 to use a local backend.
const api = process.env.VOID_API || 'https://voidbp.com';
const proxy = Object.fromEntries(
  ['/api', '/auth', '/checkout', '/dashboard', '/legal'].map((p) => [p, { target: api, changeOrigin: true }]),
);

export default defineConfig({
  server: { proxy },
  preview: { proxy },
});
