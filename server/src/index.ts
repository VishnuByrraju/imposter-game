import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { CLIENT_ORIGIN, PORT, TICK_MS } from './config.js';
import { availableCategories, handleMaintenance, publicState, roomHasAnyActive } from './game/engine.js';
import { createRoomRepository } from './repositories/index.js';
import { registerSocketHandlers } from './sockets/registerSocketHandlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap(): Promise<void> {
  const repo = await createRoomRepository();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'imposter-game-server' });
  });

  app.get('/api/public-rooms', async (_req, res) => {
    const rooms = await repo.listPublicRooms(40);
    res.json({
      rooms: rooms.map((room) => {
        const pub = publicState(room);
        return {
          code: pub.code,
          phase: pub.phase,
          playersOnline: pub.players.filter((p) => p.presence === 'online').length,
          playersActive: pub.players.filter((p) => p.presence !== 'inactive').length,
          maxPlayers: pub.settings.maxPlayers,
          round: pub.roundIndex,
        };
      }),
    });
  });

  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const server = http.createServer(app);

  const io = new Server(server, {
    cors: {
      origin: CLIENT_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 25000,
    pingInterval: 10000,
    transports: ['websocket', 'polling'],
  });

  registerSocketHandlers(io, repo);

  setInterval(async () => {
    const rooms = await repo.listRooms();

    for (const room of rooms) {
      const changed = handleMaintenance(room);
      if (!roomHasAnyActive(room)) {
        await repo.deleteRoom(room.code);
        continue;
      }

      if (!changed) continue;
      await repo.saveRoom(room);
      const pub = publicState(room);
      io.to(room.code).emit('state:update', {
        room: pub,
        categories: availableCategories(),
        revealRoles: room.phase === 'ROUND_SUMMARY' ? room.round.playerRoles : null,
      });

      for (const player of Object.values(room.players)) {
        if (!player.socketId) continue;
        io.to(player.socketId).emit('state:private', {
          playerId: player.id,
          role: room.round.playerRoles[player.id] ?? null,
          word: room.round.playerWords[player.id] ?? null,
          category:
            room.round.playerRoles[player.id] === 'CREWMATE' || room.settings.showCategoryToImposter
              ? room.round.categoryLabel
              : null,
          teammateNames:
            room.round.playerRoles[player.id] === 'IMPOSTER' && room.settings.imposterKnowsOtherImposters
              ? room.round.imposters
                  .filter((id) => id !== player.id)
                  .map((id) => room.players[id]?.name)
                  .filter(Boolean)
              : [],
        });
      }
    }
  }, TICK_MS);

  server.listen(PORT, () => {
    console.log(`✅ Guess the Imposter server running at http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server', err);
  process.exit(1);
});
