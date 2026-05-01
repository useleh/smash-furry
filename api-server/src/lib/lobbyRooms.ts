import type { WebSocket } from "ws";
import { logger } from "./logger";

// Protocol used by the inline lobby UI in artifacts/vibebrawl/index.html.
// Client → Server: { type:"create"|"join"|"leave"|"start", name?, code? }
// Server → Client:
//   { type:"joined", playerId, room }     (sent only to the player who joined)
//   { type:"room", room }                 (broadcast on room state change)
//   { type:"left" }                       (sent only to the leaving player)
//   { type:"error", message }
//   { type:"start" }                      (broadcast when host starts)

export interface LobbyPlayer {
  id: string;
  name: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface LobbyRoom {
  code: string;
  hostId: string;
  players: LobbyPlayer[];
  maxPlayers: number;
  createdAt: number;
}

const rooms = new Map<string, LobbyRoom>();
const players = new Map<string, LobbyPlayer>();

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return "R" + Date.now().toString(36).toUpperCase().slice(-4);
}

function newId(): string {
  return (
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10)
  );
}

function serializeRoom(room: LobbyRoom) {
  return {
    code: room.code,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      isHost: p.id === room.hostId,
    })),
  };
}

function send(ws: WebSocket, msg: unknown) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcastRoom(room: LobbyRoom) {
  const payload = JSON.stringify({ type: "room", room: serializeRoom(room) });
  for (const p of room.players) {
    if (p.ws.readyState === 1) p.ws.send(payload);
  }
}

function sendError(ws: WebSocket, message: string) {
  send(ws, { type: "error", message });
}

export function registerLobbyPlayer(ws: WebSocket): LobbyPlayer {
  const player: LobbyPlayer = {
    id: newId(),
    name: "Player",
    ws,
    roomCode: null,
  };
  players.set(player.id, player);
  logger.info({ playerId: player.id }, "Lobby WS player connected");
  return player;
}

function leaveRoom(player: LobbyPlayer, notifySelf: boolean) {
  const code = player.roomCode;
  player.roomCode = null;
  if (!code) {
    if (notifySelf) send(player.ws, { type: "left" });
    return;
  }
  const room = rooms.get(code);
  if (!room) {
    if (notifySelf) send(player.ws, { type: "left" });
    return;
  }
  room.players = room.players.filter((p) => p.id !== player.id);
  if (room.players.length === 0) {
    rooms.delete(code);
    logger.info({ code }, "Lobby room deleted (empty)");
  } else {
    if (room.hostId === player.id) {
      room.hostId = room.players[0].id;
    }
    broadcastRoom(room);
  }
  if (notifySelf) send(player.ws, { type: "left" });
}

export function handleLobbyMessage(player: LobbyPlayer, raw: string) {
  let msg: { type?: string; name?: string; code?: string };
  try {
    msg = JSON.parse(raw);
  } catch {
    sendError(player.ws, "Mensaje inválido");
    return;
  }
  if (!msg || typeof msg.type !== "string") {
    sendError(player.ws, "Mensaje inválido");
    return;
  }

  // Always update name when provided so the lobby reflects the latest input.
  if (typeof msg.name === "string") {
    const cleaned = msg.name.trim().slice(0, 16);
    if (cleaned) player.name = cleaned;
  }

  switch (msg.type) {
    case "create": {
      leaveRoom(player, false);
      const code = newCode();
      const room: LobbyRoom = {
        code,
        hostId: player.id,
        players: [player],
        maxPlayers: 4,
        createdAt: Date.now(),
      };
      rooms.set(code, room);
      player.roomCode = code;
      logger.info(
        { code, hostId: player.id, name: player.name },
        "Lobby room created",
      );
      send(player.ws, {
        type: "joined",
        playerId: player.id,
        room: serializeRoom(room),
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
      if (
        !room.players.some((p) => p.id === player.id) &&
        room.players.length >= room.maxPlayers
      ) {
        sendError(player.ws, "Sala llena");
        return;
      }
      // If already in another room, leave it silently.
      if (player.roomCode && player.roomCode !== code) {
        leaveRoom(player, false);
      }
      if (!room.players.some((p) => p.id === player.id)) {
        room.players.push(player);
        player.roomCode = code;
      }
      logger.info(
        { code, playerId: player.id, name: player.name },
        "Player joined lobby room",
      );
      send(player.ws, {
        type: "joined",
        playerId: player.id,
        room: serializeRoom(room),
      });
      // Notify the rest of the room of the new player list.
      const others = room.players.filter((p) => p.id !== player.id);
      const payload = JSON.stringify({
        type: "room",
        room: serializeRoom(room),
      });
      for (const p of others) {
        if (p.ws.readyState === 1) p.ws.send(payload);
      }
      break;
    }
    case "leave": {
      leaveRoom(player, true);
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
      logger.info({ code: room.code }, "Lobby match starting");
      const payload = JSON.stringify({ type: "start" });
      for (const p of room.players) {
        if (p.ws.readyState === 1) p.ws.send(payload);
      }
      break;
    }
    default:
      // Ignore unknown messages.
      break;
  }
}

export function handleLobbyDisconnect(player: LobbyPlayer) {
  logger.info({ playerId: player.id }, "Lobby WS player disconnected");
  leaveRoom(player, false);
  players.delete(player.id);
}

export function getLobbyStats() {
  return { rooms: rooms.size, players: players.size };
}
