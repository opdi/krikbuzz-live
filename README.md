# KRikbuzz Live

Real-time cricket match centre built for **India AI Open Round 2**, featuring live ball-by-ball WebSocket streaming, AI-powered commentary, over predictions, leaderboard, moderated fan chat, and **Ask the Match**.

## Tech Stack
- **Frontend**: React, Vite, Tailwind CSS, React Router, Zustand (Vercel)
- **Backend**: Node.js, Express.js, Native WebSocket (`ws`), Prisma ORM, PostgreSQL (Neon), JWT, `bcrypt` (Render)
- **AI**: Google Gemini API

## Monorepo Structure
- `client/` — React + Vite frontend
- `server/` — Express + `ws` + Prisma backend

## Getting Started

### 1. Server Setup
```bash
cd server
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

### 2. Client Setup
```bash
cd client
cp .env.example .env
npm install
npm run dev
```

### 3. Running Tests
```bash
cd server
npm test
```

## Health Check
- `GET /api/health` → `200 OK` with `{"status":"ok"}`

## Live Match, Simulator & WebSocket (Milestone 3)

### Simulator
- On server startup (`npm run dev` or `npm start` in `server/`), the `"demo"` match is automatically created/ensured and its simulator starts generating a delivery every ~2.5 seconds.
- Only one simulator instance can run per match.
- Admin manual trigger: `POST /api/matches/:id/simulate` (requires `Authorization: Bearer <admin_jwt>`).

### Example API Requests
```bash
# List matches with live scoreboard
curl http://localhost:4000/api/matches

# Fetch all balls for demo match after sequence 0
curl "http://localhost:4000/api/matches/demo/balls?since=0"
```

### WebSocket & Reconnect Replay
- Connect to: `ws://localhost:4000/ws?matchId=demo&since=0`
- Every ball message has the format: `{"type":"ball","seq":1,"over":1,"ball":1,...}`
- **Testing Reconnect Replay**:
  1. Connect with `since=0` and note the last received `seq` (e.g., `5`).
  2. Disconnect, wait a few seconds for new balls to be persisted, then reconnect with `since=5`.
  3. The server replays all missed balls (`seq > 5`) in ascending order before switching to live delivery without duplicates.
