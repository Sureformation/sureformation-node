import { defineConfig } from 'vitest/config';

// The SDK's own test config, so Vitest never picks up the main application's vite.config.js above this folder.
export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
    },
});
