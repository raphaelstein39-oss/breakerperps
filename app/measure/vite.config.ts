import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Measurement build only: the app (index.html) and the fixture page of the
// live activity (measure/live-activity.html) and of a real account's stress
// test (measure/stress-account.html) and rule screen (measure/rule-account.html).
// No env file is read: envDir is
// this folder, which holds none. VITE_RPC_URL comes from the command line
// (a placeholder such as http://127.0.0.1:9). The deployed build uses
// ../vite.config.ts, which builds index.html alone.
const app = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  root: app,
  envDir: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    sourcemap: false,
    rollupOptions: { input: { index: app + "index.html", live: app + "measure/live-activity.html", account: app + "measure/stress-account.html", rule: app + "measure/rule-account.html" } },
  },
});
