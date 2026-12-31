// Use another loopback port when a developer already has the MCP host open.
export const hostPort=process.env.WORKER_TEST_HOST_PORT??'8799';
export const host='http://127.0.0.1:'+hostPort;
