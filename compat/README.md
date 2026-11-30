# Cached MCP widget assets

The ChatGPT host can retain an MCP resource and the browser can retain its hashed scripts across a Worker release. The cached code still requests its original model and texture URLs.

`mcp/assets/` holds the v36 files from commit `45b7e99`, the v37 entry script from `4a824a3` and the v38 files from `2e6e10c` that differ from the current asset bundle. Vite copies them into `dist/mcp/assets/` alongside the current output. Keep their original names and exact bytes. When replacing a released MCP bundle, preserve its changed files here so cached widgets can still load their dependencies.
