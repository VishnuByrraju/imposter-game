# Guess the Imposter (Production-Ready Multiplayer)

Real-time social deduction game with strict server-authoritative state, resilient reconnect, room host migration, phase timers, and persistent room state (Redis-backed).

## Tech Stack

- **Frontend:** React + Vite + TypeScript + Tailwind CSS + Lucide + Framer Motion
- **Backend:** Node.js + Express + Socket.IO + TypeScript
- **State/Persistence:** Redis (with in-memory fallback repository)
- **Deploy:** Docker + docker-compose (WebSocket-ready)

---

## Features implemented

- Create/join room with short invite code and `?room=CODE` links.
- Public/private room support + public room browser.
- Host controls and automatic host migration.
- Reconnection by `playerId` **or** case-insensitive same-name recovery.
- Persistent player score/stats across reconnects and rounds.
- Presence indicators: online/offline/inactive with grace period.
- Host tools: lock room, kick players, skip AFK clue turns.
- Full game phases:
  - Lobby
  - Role Reveal (private role/word payload)
  - Turn-based clue round
  - Discussion (pause/resume/+30s)
  - Secret voting (+ revote on tie)
  - Optional imposter last-guess steal
  - Round summary + cumulative leaderboard
- Category system with:
  - 8 built-in categories
  - random all-categories mode
  - custom word/category mode
  - decoy word mode
- Security model:
  - No secret roles/words in room broadcast state.
  - Private role payload emitted per socket.

---

## Directory Structure

```text
.
├── client/
│   ├── src/
│   │   ├── lib/
│   │   │   ├── audio.ts
│   │   │   ├── socket.ts
│   │   │   └── storage.ts
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   ├── styles.css
│   │   └── types.ts
│   ├── index.html
│   ├── postcss.config.js
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   └── vite.config.ts
├── server/
│   └── src/
│       ├── game/
│       │   ├── engine.ts
│       │   └── words.ts
│       ├── repositories/
│       │   ├── index.ts
│       │   ├── MemoryRoomRepository.ts
│       │   ├── RedisRoomRepository.ts
│       │   └── RoomRepository.ts
│       ├── sockets/
│       │   └── registerSocketHandlers.ts
│       ├── utils/
│       │   └── random.ts
│       ├── config.ts
│       ├── index.ts
│       └── types.ts
├── docker-compose.yml
├── Dockerfile
└── package.json
```

---

## Local Development

```bash
npm install
npm run dev
```

- Client: `http://localhost:5173`
- Server: `http://localhost:8080`

### Optional env vars

- `PORT` (default: `8080`)
- `CLIENT_ORIGIN` (default: `*`)
- `REDIS_URL` (if omitted, server uses in-memory store)
- `ROOM_TTL_SECONDS` (default: 28800)

---

## Docker / Self-host

```bash
docker compose up --build -d
```

- App exposed on `${PORT:-8080}`
- Redis included as `redis` service
- Socket.IO works behind reverse proxies that support WebSocket upgrades (Nginx/Traefik)

---

## Production reverse proxy notes

Ensure your proxy forwards:
- `Upgrade` and `Connection` headers
- `/socket.io` path with WebSocket support
- sticky sessions are recommended for multi-instance scaling unless using a Socket.IO adapter

