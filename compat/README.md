# Cached MCP widget assets

The ChatGPT host can retain an MCP resource and the browser can retain its hashed scripts across a Worker release. The cached code still requests its original model and texture URLs.

`mcp/assets/` holds files from the v36 (`45b7e99`), v37 (`4a824a3` and `9cc6b31`), v38 (`2e6e10c`), v39 (`f1cb69a`), and v40 (`83ebe0c`) builds that differ from the current asset bundle. Vite copies them into `dist/mcp/assets/` alongside the current output. Keep their original names and exact bytes. When replacing a released MCP bundle, preserve its changed files here so cached widgets can still load their dependencies.
