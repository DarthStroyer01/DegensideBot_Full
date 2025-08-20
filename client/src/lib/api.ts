import { config } from '@/config';
import { BotKpis, PairMetrics, OrderEvent, RiskConfig } from '@/types';
import { mockAPI } from './mock';
import { apiRequest } from './queryClient';

interface LogsResponse {
  events: OrderEvent[];
  next?: string;
}

export interface API {
  getKpis(): Promise<BotKpis>;
  listPairs(params?: Record<string, any>): Promise<PairMetrics[]>;
  getPair(pairId: string): Promise<PairMetrics>;
  updateRisk(conf: Partial<RiskConfig>): Promise<RiskConfig>;
  listLogs(cursor?: string): Promise<LogsResponse>;
  streamLive(onMessage: (msg: OrderEvent | PairMetrics) => void): () => void;
}

class RealAPI implements API {
  async getKpis(): Promise<BotKpis> {
    const res = await apiRequest('GET', `${config.API_BASE_URL}/kpis`);
    return res.json();
  }

  async listPairs(params?: Record<string, any>): Promise<PairMetrics[]> {
    const query = params ? '?' + new URLSearchParams(params).toString() : '';
    const res = await apiRequest('GET', `${config.API_BASE_URL}/pairs${query}`);
    return res.json();
  }

  async getPair(pairId: string): Promise<PairMetrics> {
    const res = await apiRequest('GET', `${config.API_BASE_URL}/pairs/${encodeURIComponent(pairId)}`);
    return res.json();
  }

  async updateRisk(conf: Partial<RiskConfig>): Promise<RiskConfig> {
    const res = await apiRequest('POST', `${config.API_BASE_URL}/risk`, conf);
    return res.json();
  }

  async listLogs(cursor?: string): Promise<LogsResponse> {
    const query = cursor ? '?cursor=' + cursor : '';
    const res = await apiRequest('GET', `${config.API_BASE_URL}/logs${query}`);
    return res.json();
  }

  streamLive(onMessage: (msg: OrderEvent | PairMetrics) => void): () => void {
    const ws = new WebSocket(config.WS_URL);
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      onMessage(data);
    };

    return () => {
      ws.close();
    };
  }
}

export const api: API = config.DATASOURCE === 'MOCK' ? mockAPI : new RealAPI();
