import http from "node:http";
import { WebSocketServer } from "ws";
import app from "./app";
import { logger } from "./lib/logger";
import {
  registerPlayer,
  handleMessage,
  handleDisconnect,
  getStats,
} from "./lib/rooms";
import {
  registerLobbyPlayer,
  handleLobbyMessage,
  handleLobbyDisconnect,
  getLobbyStats,
} from "./lib/lobbyRooms";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = http.createServer(app);

const wss = new WebSocketServer({ noServer: true });
const wssLobby = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = (req.url || "").split("?")[0];
  if (url === "/api/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  } else if (url === "/api/lobby/ws") {
    wssLobby.handleUpgrade(req, socket, head, (ws) => {
      wssLobby.emit("connection", ws, req);
    });
  } else {
    socket.destroy();
  }
});

function attachKeepAlive(ws: import("ws").WebSocket) {
  const ping = setInterval(() => {
    if (ws.readyState === 1) {
      try {
        ws.ping();
      } catch {
        // ignore
      }
    } else {
      clearInterval(ping);
    }
  }, 25_000);
  ws.on("close", () => clearInterval(ping));
}

wss.on("connection", (ws) => {
  const player = registerPlayer(ws);
  ws.on("message", (data) => {
    try {
      handleMessage(player, data.toString());
    } catch (err) {
      logger.warn({ err, playerId: player.id }, "Error handling WS message");
    }
  });
  ws.on("close", () => handleDisconnect(player));
  ws.on("error", (err) => {
    logger.warn({ err, playerId: player.id }, "WS error");
  });
  attachKeepAlive(ws);
});

wssLobby.on("connection", (ws) => {
  const player = registerLobbyPlayer(ws);
  ws.on("message", (data) => {
    try {
      handleLobbyMessage(player, data.toString());
    } catch (err) {
      logger.warn(
        { err, playerId: player.id },
        "Error handling lobby WS message",
      );
    }
  });
  ws.on("close", () => handleLobbyDisconnect(player));
  ws.on("error", (err) => {
    logger.warn({ err, playerId: player.id }, "Lobby WS error");
  });
  attachKeepAlive(ws);
});

setInterval(() => {
  const s = getStats();
  const sl = getLobbyStats();
  if (s.players + s.rooms + sl.players + sl.rooms > 0) {
    logger.info({ ws: s, lobby: sl }, "WS stats");
  }
}, 60_000).unref();

server.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening (HTTP + WS at /api/ws)");
});
