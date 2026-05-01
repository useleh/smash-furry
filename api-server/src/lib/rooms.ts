import type { WebSocket } from "ws";
import { logger } from "./logger";

export interface Player {
  id: string;
  name: string;
  ws: WebSocket;
  roomCode: string | null;
}

export interface Room {
  code: string;
  hostId: string;
  players: Player[];
  createdAt: number;
}

const rooms = new Map<string, Room>();
const players = new Map<string, Player>();

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return "R" + Date.now().toString(36).toUpperCase().slice(-4);
}

function generatePlayerId(): string {
  return (
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10)
  );
}

function serializeRoom(room: Room) {
  return {
    code: room.code,
    hostId: room.hostId,
    players: room.players.map((p) => ({ id: p.id, name: p.name })),
  };
}

function broadcastRoom(room: Room) {
  const payload = JSON.stringify({ type: "room", room: serializeRoom(room) });
  for (const p of room.players) {
    if (p.ws.readyState === 1) p.ws.send(payload);
  }
}

function send(ws: WebSocket, msg: unknown) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function sendError(ws: WebSocket, error: string) {
  send(ws, { type: "error", error });
}

export function registerPlayer(ws: WebSocket): Player {
  const player: Player = {
    id: generatePlayerId(),
    name: "Player",
    ws,
    roomCode: null,
  };
  players.set(player.id, player);
  send(ws, { type: "hello", id: player.id });
  logger.info({ playerId: player.id }, "WS player connected");
  return player;
}

function leaveRoom(player: Player, silent = false) {
  if (!player.roomCode) return;
  const room = rooms.get(player.roomCode);
  player.roomCode = null;
  if (!room) return;

  room.players = room.players.filter((p) => p.id !== player.id);
  if (room.players.length === 0) {
    rooms.delete(room.code);
    logger.info({ code: room.code }, "Room deleted (empty)");
    return;
  }
  if (room.hostId === player.id) {
    room.hostId = room.players[0].id;
  }
  if (!silent) broadcastRoom(room);
}

export function handleMessage(player: Player, raw: string) {
  let msg: { type: string; name?: string; code?: string };
  try {
    msg = JSON.parse(raw);
  } catch {
    sendError(player.ws, "Mensaje inválido");
    return;
  }

  const cleanName = (player.name = (msg.name || player.name || "Player")
    .toString()
    .trim()
    .slice(0, 16) || "Player");
  player.name = cleanName;

  switch (msg.type) {
    case "create": {
      leaveRoom(player, true);
      const code = generateRoomCode();
      const room: Room = {
        code,
        hostId: player.id,
        players: [player],
        createdAt: Date.now(),
      };
      rooms.set(code, room);
      player.roomCode = code;
      logger.info(
        { code, hostId: player.id, name: player.name },
        "Room created",
      );
      send(player.ws, {
        type: "room",
        room: serializeRoom(room),
        youAreHost: true,
      });
      break;
    }
    case "join": {
      const code = (msg.code || "").toString().toUpperCase().trim();
      if (!code) {
        sendError(player.ws, "Código vacío");
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendError(player.ws, "Sala no encontrada");
        return;
      }
      if (room.players.length >= 4) {
        sendError(player.ws, "Sala llena");
        return;
      }
      if (room.players.some((p) => p.id === player.id)) {
        send(player.ws, {
          type: "room",
          room: serializeRoom(room),
          youAreHost: room.hostId === player.id,
        });
        return;
      }
      leaveRoom(player, true);
      room.players.push(player);
      player.roomCode = code;
      logger.info(
        { code, playerId: player.id, name: player.name },
        "Player joined room",
      );
      broadcastRoom(room);
      break;
    }
    case "start": {
      if (!player.roomCode) return;
      const room = rooms.get(player.roomCode);
      if (!room) return;
      if (room.hostId !== player.id) {
        sendError(player.ws, "Solo el host puede iniciar");
        return;
      }
      logger.info({ code: room.code }, "Match starting");
      const payload = JSON.stringify({ type: "start" });
      for (const p of room.players) {
        if (p.ws.readyState === 1) p.ws.send(payload);
      }
      break;
    }
    case "leave": {
      leaveRoom(player);
      break;
    }
    default:
      // unknown messages are ignored to keep the connection alive
      break;
  }
}

export function handleDisconnect(player: Player) {
  logger.info({ playerId: player.id }, "WS player disconnected");
  leaveRoom(player);
  players.delete(player.id);
}

export function getStats() {
  return {
    rooms: rooms.size,
    players: players.size,
  };
}
