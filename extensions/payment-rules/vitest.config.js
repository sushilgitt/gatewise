// Keeps vitest from picking up the parent app's Vite config.
export default {
  test: {
    include: ["tests/**/*.test.ts"],
  },
};
