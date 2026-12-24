# KRikbuzz Live — Architecture

## Overview
KRikbuzz Live is a monorepo with an independently deployable `client/` (Vercel) and `server/` (Render) backed by Neon PostgreSQL via Prisma ORM.

## Core Architectural Decisions

1. **REST + Native WebSocket (`ws`)**
   - REST handles authentication, match queries, predictions, leaderboard, chat submission, and Ask the Match.
   - Native `ws` at `/ws?matchId=<id>&since=<seq>` streams raw `{ "type": "ball", "seq": <int>, ... }` messages.
   - **Ordered Replay & Race-Condition Handling**: On connect, the socket buffers incoming live broadcasts while querying PostgreSQL for `seq > since`. Once replayed, buffered events with `seq > lastSentSeq` are flushed in order before switching to live streaming.

2. **Asynchronous AI Commentary**
   - Every delivery is persisted to PostgreSQL with an atomically allocated `seq` and broadcast immediately over `/ws` without waiting for Gemini.
   - AI commentary is generated asynchronously and stored/updated without blocking the live ball pipeline.

3. **Over-Numbering & Legal Delivery Convention**
   - **1-indexed overs**: Over `1` consists of the first 6 legal deliveries (`ballInOver` 1..6), Over `2` is the next 6 legal deliveries, etc.
   - `isLegal` is `false` for wides (`WIDE`) and no-balls (`NO_BALL`), and `true` for normal deliveries, byes (`BYE`), and leg-byes (`LEG_BYE`).
   - Overs display as `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)`.
   - `batterRuns`, `extras`, `totalRuns`, and wicket fields are stored separately on each `Ball`.

4. **Predictions & Locking**
   - Predictions target a specific upcoming `(innings, over)` with bucket `"0-5"`, `"6-10"`, or `"11+"`.
   - Enforced at DB level via `@@unique([userId, matchId, innings, over])`.
   - Predictions lock as soon as the target over begins.
   - Scoring: `10` points for exact bucket match, `3` points for adjacent bucket.

5. **Roles & Security**
   - Public `POST /api/auth/signup` always assigns the `fan` role.
   - `admin` accounts are provisioned securely (e.g., via seed/admin script, never via public signup).
   - Password hashes and secrets are never returned in API responses.
