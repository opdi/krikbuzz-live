import http from 'node:http';
import { loadEnv } from './config/env.js';
import { createApp } from './app.js';

const env = loadEnv();
const app = createApp({ clientOrigin: env.CLIENT_ORIGIN, env });
const server = http.createServer(app);

server.listen(env.PORT, () => {
  console.log(`KRikbuzz Live server listening on port ${env.PORT}`);
});
