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
