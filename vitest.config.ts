import {defineConfig} from 'vitest/config';
export default defineConfig({test:{
 include:['__test__/**/*.test.ts'],
 environment:'node',
 // Several files run full physics races. Bound worker contention so the
 // existing per-test timeout can detect a hung race rather than CPU saturation.
 maxWorkers:2,
}});
