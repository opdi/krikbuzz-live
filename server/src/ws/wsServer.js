import { WebSocketServer } from 'ws';
import { formatBall } from '../services/matchService.js';

const MAX_REPLAY_BUFFER = 500;
const MAX_EVENT_BUFFER = 200;

export function createWsHub({ server, prisma }) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // matchId -> Set<ClientState>

  function getRoom(matchId) {
    let set = rooms.get(matchId);
    if (!set) {
      set = new Set();
      rooms.set(matchId, set);
    }
    return set;
  }

  function sendBallToClient(client, ball) {
    if (client.ws.readyState !== 1) return;
    if (client.sentSeqs.has(ball.seq)) return;
    client.sentSeqs.add(ball.seq);
    client.lastSentSeq = Math.max(client.lastSentSeq, ball.seq);
    client.ws.send(JSON.stringify({ type: 'ball', ...ball }));
  }

  function broadcastBall(matchId, ball) {
    const room = rooms.get(matchId);
    if (!room) return;

    for (const client of room) {
      if (client.state === 'replaying') {
        if (client.buffer.length < MAX_REPLAY_BUFFER) {
          client.buffer.push(ball);
        }
      } else if (client.state === 'live') {
        sendBallToClient(client, ball);
      }
    }
  }

  function broadcastChat(matchId, chatMessage) {
    const room = rooms.get(matchId);
    if (!room) return;

    const payload = JSON.stringify({ type: 'chat', ...chatMessage });
    for (const client of room) {
      if (client.state === 'replaying') {
        if (client.eventBuffer.length < MAX_EVENT_BUFFER) {
          client.eventBuffer.push(payload);
        }
      } else if (client.state === 'live' && client.ws.readyState === 1) {
        client.ws.send(payload);
      }
    }
  }

  function broadcastCommentary(matchId, { ballSeq, text }) {
    const room = rooms.get(matchId);
    if (!room) return;

    const payload = JSON.stringify({ type: 'commentary', ballSeq, text });
    for (const client of room) {
      if (client.state === 'replaying') {
        if (client.eventBuffer.length < MAX_EVENT_BUFFER) {
          client.eventBuffer.push(payload);
        }
      } else if (client.state === 'live' && client.ws.readyState === 1) {
        client.ws.send(payload);
      }
    }
  }

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, url);
    });
  });

  wss.on('connection', async (ws, _request, url) => {
    const matchId = url.searchParams.get('matchId');
    const sinceRaw = url.searchParams.get('since') ?? '0';

    if (!matchId || !/^\d+$/.test(sinceRaw)) {
      ws.close(1008, 'Invalid matchId or since parameter');
      return;
    }

    const since = Number(sinceRaw);

    try {
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        ws.close(1008, 'Match not found');
        return;
      }

      const client = {
        ws,
        state: 'replaying',
        buffer: [],
        eventBuffer: [],
        sentSeqs: new Set(),
        lastSentSeq: since,
      };

      const room = getRoom(matchId);
      room.add(client);

      ws.on('close', () => {
        room.delete(client);
        if (room.size === 0) {
          rooms.delete(matchId);
        }
      });

      ws.on('error', () => {
        room.delete(client);
      });

      const missedBalls = await prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: since },
        },
        orderBy: { seq: 'asc' },
      });

      if (ws.readyState !== 1) return;

      for (const b of missedBalls) {
        sendBallToClient(client, formatBall(b));
      }

      client.buffer.sort((a, b) => a.seq - b.seq);
      for (const bufferedBall of client.buffer) {
        if (bufferedBall.seq > client.lastSentSeq) {
          sendBallToClient(client, bufferedBall);
        }
      }
      client.buffer = [];

      for (const bufferedEvent of client.eventBuffer) {
        if (ws.readyState === 1) {
          ws.send(bufferedEvent);
        }
      }
      client.eventBuffer = [];
      client.state = 'live';
    } catch (err) {
      console.error('WebSocket connection error:', err?.message ?? err);
      if (ws.readyState === 1) {
        ws.close(1011, 'Internal server error');
      }
    }
  });

  function close() {
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close();
  }

  return {
    wss,
    broadcastBall,
    broadcastChat,
    broadcastCommentary,
    close,
  };
}
