import http from 'node:http';
import { loadEnv } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { createApp } from './app.js';
import { ensureDemoMatch } from './services/matchService.js';
import { createSimulatorManager } from './services/simulatorService.js';
import { createWsHub } from './ws/wsServer.js';
import { createCommentaryService } from './services/commentaryService.js';
import { createAiProvider } from './services/aiProvider.js';

const env = loadEnv();
const server = http.createServer();
const wsHub = createWsHub({ server, prisma });
const commentaryService = createCommentaryService({
  prisma,
  aiProvider: createAiProvider({ env }),
  onCommentary: (matchId, payload) => wsHub.broadcastCommentary(matchId, payload),
});
const simulator = createSimulatorManager({
  prisma,
  onBall: (matchId, ball) => {
    wsHub.broadcastBall(matchId, ball);
    commentaryService.enqueueCommentary(matchId, ball);
  },
});

const app = createApp({
  clientOrigin: env.CLIENT_ORIGIN,
  env,
  prismaClient: prisma,
  simulator,
  onChat: (matchId, chatPayload) => wsHub.broadcastChat(matchId, chatPayload),
});

server.on('request', app);

async function start() {
  await ensureDemoMatch(prisma);
  if (process.env.DISABLE_DEMO_SIMULATOR !== 'true') {
    simulator.startSimulator('demo', { intervalMs: 2500 });
}
  server.listen(env.PORT, () => {
    console.log(`KRikbuzz Live server listening on port ${env.PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
