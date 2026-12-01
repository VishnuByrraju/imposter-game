import type { RoomRecord } from '../types.js';

export interface RoomRepository {
  getRoom(code: string): Promise<RoomRecord | null>;
  saveRoom(room: RoomRecord): Promise<void>;
  deleteRoom(code: string): Promise<void>;
  listRooms(): Promise<RoomRecord[]>;
  listPublicRooms(limit?: number): Promise<RoomRecord[]>;
}
