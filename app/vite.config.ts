import { defineConfig } from "vite";

// The repo-root .env holds VITE_RPC_URL (key-less). Only VITE_* variables
// reach the client bundle.
export default defineConfig({
  envDir: "..",
  build: { outDir: "dist", sourcemap: false },
});
