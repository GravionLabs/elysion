import type { RoomInfo } from '../../app/board/room-api';
import type { Route } from './http';
import { ok } from './http';

const NO_ROOMS: RoomInfo[] = [];

export const roomRoutes: Route[] = [
  { method: 'GET', path: '/api/rooms', answer: () => ok(NO_ROOMS) },
];
