import { ROOM_TTL_SECONDS } from '../config.js';
import type { RoomRecord } from '../types.js';
import type { RoomRepository } from './RoomRepository.js';

export class MemoryRoomRepository implements RoomRepository {
  private rooms = new Map<string, RoomRecord>();

  async getRoom(code: string): Promise<RoomRecord | null> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    if (Date.now() - room.updatedAt > ROOM_TTL_SECONDS * 1000) {
      this.rooms.delete(code.toUpperCase());
      return null;
    }
    return structuredClone(room);
  }

  async saveRoom(room: RoomRecord): Promise<void> {
    this.rooms.set(room.code, structuredClone(room));
  }

  async deleteRoom(code: string): Promise<void> {
    this.rooms.delete(code.toUpperCase());
  }

  async listRooms(): Promise<RoomRecord[]> {
    const now = Date.now();
    const out: RoomRecord[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > ROOM_TTL_SECONDS * 1000) {
        this.rooms.delete(code);
        continue;
      }
      out.push(structuredClone(room));
    }
    return out;
  }

  async listPublicRooms(limit = 30): Promise<RoomRecord[]> {
    const rooms = await this.listRooms();
    return rooms
      .filter((r) => r.settings.publicRoom && !r.settings.roomLocked)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }
}
