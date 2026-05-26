/// <reference types="vitest" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import { georepApiPlugin } from "./src/api/vitePlugin";

export default defineConfig({
  plugins: [react(), georepApiPlugin()],
  test: {
    environment: "jsdom",
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    setupFiles: ["./vitest.setup.ts"]
  }
});
