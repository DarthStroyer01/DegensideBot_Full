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
  listTrades(limit?: number): Promise<any[]>;
  getPortfolio(): Promise<any>;
  updateRisk(conf: Partial<RiskConfig>): Promise<RiskConfig>;
  listLogs(params?: { limit?: number; type?: string; side?: string; since?: string }): Promise<LogsResponse>;
  analyticsTimeseries(params?: { bucket?: 'hour' | 'day'; since?: string }): Promise<Array<{ ts: string; pnl: number; fees: number; trades: number }>>;
  analyticsByPair(): Promise<Array<{ pair: string; trades: number; pnl: number; fees: number }>>;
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

  async listTrades(limit?: number): Promise<any[]> {
    const query = limit ? `?limit=${limit}` : '';
    const res = await apiRequest('GET', `${config.API_BASE_URL}/trades${query}`);
    return res.json();
  }

  async getPortfolio(): Promise<any> {
    const res = await apiRequest('GET', `${config.API_BASE_URL}/portfolio`);
    return res.json();
  }

  async updateRisk(conf: Partial<RiskConfig>): Promise<RiskConfig> {
    const res = await apiRequest('POST', `${config.API_BASE_URL}/risk`, conf);
    return res.json();
  }

  async listLogs(params?: { limit?: number; type?: string; side?: string; since?: string }): Promise<LogsResponse> {
    const q = new URLSearchParams();
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.type) q.set('type', params.type);
    if (params?.side) q.set('side', params.side);
    if (params?.since) q.set('since', params.since);
    const query = q.toString() ? '?' + q.toString() : '';
    const res = await apiRequest('GET', `${config.API_BASE_URL}/logs${query}`);
    return res.json();
  }

  async analyticsTimeseries(params?: { bucket?: 'hour' | 'day'; since?: string }) {
    const q = new URLSearchParams();
    if (params?.bucket) q.set('bucket', params.bucket);
    if (params?.since) q.set('since', params.since);
    const query = q.toString() ? '?' + q.toString() : '';
    const res = await apiRequest('GET', `${config.API_BASE_URL}/analytics/timeseries${query}`);
    return res.json();
  }

  async analyticsByPair() {
    const res = await apiRequest('GET', `${config.API_BASE_URL}/analytics/by-pair`);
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
