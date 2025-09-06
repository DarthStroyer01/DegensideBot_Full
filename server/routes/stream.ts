import type { Express, Request, Response } from "express";
import { WebSocketServer } from "ws";
import { bus } from "../core/events";
import type { OrderEvent, PairMetrics } from "../shared/types";
import { createServer, type Server } from "http";

export function registerStream(app: Express, server: Server) {
  const wss = new WebSocketServer({ server, path: "/api/ws" });
  const wssCompat = new WebSocketServer({ server, path: "/ws" });

  const handle = (ws: any) => {
    const onMessage = (msg: any) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    bus.on("message", onMessage);
    ws.on("close", () => bus.off("message", onMessage));
  };

  wss.on("connection", handle);
  wssCompat.on("connection", handle);

  app.get("/api/stream", (req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const send = (data: any) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const onMessage = (msg: any) => send(msg);
    bus.on("message", onMessage);

    const heartbeat = setInterval(() => send({ type: "heartbeat", ts: Date.now() }), 15000);

    req.on("close", () => {
      clearInterval(heartbeat);
      bus.off("message", onMessage);
      res.end();
    });
  });
}


