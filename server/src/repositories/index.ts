import Redis from 'ioredis';
import { REDIS_URL } from '../config.js';
import type { RoomRepository } from './RoomRepository.js';
import { MemoryRoomRepository } from './MemoryRoomRepository.js';
import { RedisRoomRepository } from './RedisRoomRepository.js';

export async function createRoomRepository(): Promise<RoomRepository> {
  if (!REDIS_URL) {
    console.log('[store] Using in-memory room repository (no REDIS_URL set)');
    return new MemoryRoomRepository();
  }

  try {
    const redis = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
    });
    await redis.connect();
    console.log('[store] Connected to Redis');
    return new RedisRoomRepository(redis);
  } catch (error) {
    console.error('[store] Redis unavailable, falling back to in-memory store', error);
    return new MemoryRoomRepository();
  }
}
