import Redis from 'ioredis';
import { ROOM_TTL_SECONDS } from '../config.js';
import type { RoomRecord } from '../types.js';
import type { RoomRepository } from './RoomRepository.js';

const ROOM_SET_KEY = 'imposter:rooms';
const PUBLIC_SET_KEY = 'imposter:rooms:public';

function roomKey(code: string): string {
  return `imposter:room:${code.toUpperCase()}`;
}

export class RedisRoomRepository implements RoomRepository {
  constructor(private redis: Redis) {}

  async getRoom(code: string): Promise<RoomRecord | null> {
    const raw = await this.redis.get(roomKey(code));
    if (!raw) return null;
    return JSON.parse(raw) as RoomRecord;
  }

  async saveRoom(room: RoomRecord): Promise<void> {
    const key = roomKey(room.code);
    const pipeline = this.redis.pipeline();
    pipeline.set(key, JSON.stringify(room), 'EX', ROOM_TTL_SECONDS);
    pipeline.sadd(ROOM_SET_KEY, room.code);
    if (room.settings.publicRoom && !room.settings.roomLocked) {
      pipeline.sadd(PUBLIC_SET_KEY, room.code);
    } else {
      pipeline.srem(PUBLIC_SET_KEY, room.code);
    }
    await pipeline.exec();
  }

  async deleteRoom(code: string): Promise<void> {
    const upper = code.toUpperCase();
    const pipeline = this.redis.pipeline();
    pipeline.del(roomKey(upper));
    pipeline.srem(ROOM_SET_KEY, upper);
    pipeline.srem(PUBLIC_SET_KEY, upper);
    await pipeline.exec();
  }

  async listRooms(): Promise<RoomRecord[]> {
    const codes = await this.redis.smembers(ROOM_SET_KEY);
    if (!codes.length) return [];

    const values = await this.redis.mget(codes.map((c) => roomKey(c)));
    const rooms: RoomRecord[] = [];
    const stale: string[] = [];

    values.forEach((value, idx) => {
      const code = codes[idx];
      if (!value) {
        stale.push(code);
        return;
      }
      rooms.push(JSON.parse(value) as RoomRecord);
    });

    if (stale.length) {
      const p = this.redis.pipeline();
      stale.forEach((code) => {
        p.srem(ROOM_SET_KEY, code);
        p.srem(PUBLIC_SET_KEY, code);
      });
      await p.exec();
    }

    return rooms;
  }

  async listPublicRooms(limit = 30): Promise<RoomRecord[]> {
    const codes = (await this.redis.smembers(PUBLIC_SET_KEY)).slice(0, limit);
    if (!codes.length) return [];
    const values = await this.redis.mget(codes.map((c) => roomKey(c)));
    return values.filter(Boolean).map((value) => JSON.parse(value as string) as RoomRecord);
  }
}
