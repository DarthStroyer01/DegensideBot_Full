import { EventEmitter } from "events";
import type { OrderEvent, PairMetrics } from "../shared/types";

type StreamEvent =
  | OrderEvent
  | PairMetrics
  | { type: "heartbeat"; ts: number }
  | { type: "venue-update"; totalUsd: number };

class BroadcastBus extends EventEmitter {
  publish(event: StreamEvent) {
    this.emit("message", event);
  }
}

export const bus = new BroadcastBus();


