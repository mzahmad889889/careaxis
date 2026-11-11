import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['apps/api/src/**/*.test.ts','apps/web/src/**/*.test.js'],environment:'node'}});
