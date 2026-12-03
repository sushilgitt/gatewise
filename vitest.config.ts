// Separate from vite.config.ts so tests don't load the React Router plugin.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["app/**/*.test.ts"],
  },
});
