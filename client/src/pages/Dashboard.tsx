import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { 
  TrendingUp, 
  DollarSign, 
  Receipt, 
  Activity,
  ArrowUpRight,
  Plus,
  Pause
} from 'lucide-react';
import { KpiCard } from '@/components/KpiCard';
import { StatusChip } from '@/components/StatusChip';
import { DataTable } from '@/components/DataTable';
import { Sparkline } from '@/components/Sparkline';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatCurrency, formatBps, formatPrice, formatTime } from '@/lib/format';
import { PairMetrics, OrderEvent } from '@/types';

export default function Dashboard() {
  const [liveEvents, setLiveEvents] = useState<OrderEvent[]>([]);
  const [pnlData, setPnlData] = useState<number[]>([]);

  // Fetch KPIs
  const { data: kpis, isLoading: kpisLoading } = useQuery({
    queryKey: ['/api/kpis'],
    queryFn: () => api.getKpis(),
    refetchInterval: 5000,
  });

  // Fetch pairs
  const { data: pairs, isLoading: pairsLoading } = useQuery({
    queryKey: ['/api/pairs'],
    queryFn: () => api.listPairs(),
    refetchInterval: 3000,
  });

  // Fetch recent logs
  const { data: logsData } = useQuery({
    queryKey: ['/api/logs'],
    queryFn: () => api.listLogs(),
    refetchInterval: 10000,
  });

  // Set up live stream
  useEffect(() => {
    const unsubscribe = api.streamLive((message) => {
      if ('type' in message) {
        // It's an OrderEvent
        setLiveEvents(prev => [message, ...prev.slice(0, 19)]);
        
        // Update PnL data if it's a FILL
        if (message.type === 'FILL' && message.pnlAfterFees) {
          setPnlData(prev => [...prev.slice(-59), message.pnlAfterFees!]);
        }
      }
    });

    return unsubscribe;
  }, []);

  const pairsColumns = [
    { 
      header: 'Pair', 
      accessor: (item: PairMetrics) => (
        <div className="flex items-center space-x-2">
          <div className="w-6 h-6 bg-orange-500 rounded-full flex items-center justify-center text-xs font-bold">
            {item.pairId.charAt(0)}
          </div>
          <span className="font-medium">{item.pairId}</span>
        </div>
      )
    },
    { 
      header: 'Price', 
      accessor: (item: PairMetrics) => (
        <span className="font-mono">{formatPrice(item.price)}</span>
      )
    },
    { 
      header: 'Spread (bps)', 
      accessor: (item: PairMetrics) => (
        <span className="font-mono">{Math.round(item.spreadBps)}</span>
      )
    },
    { 
      header: '24h Vol', 
      accessor: (item: PairMetrics) => (
        <span className="font-mono">{formatCurrency(item.vol24hUsd)}</span>
      )
    },
    { 
      header: 'Depth 2%', 
      accessor: (item: PairMetrics) => (
        <span className="font-mono">{formatCurrency(item.depth2pctUsd)}</span>
      )
    },
    { 
      header: 'Mode', 
      accessor: (item: PairMetrics) => <StatusChip status={item.mode} />
    },
    { 
      header: 'Inventory', 
      accessor: (item: PairMetrics) => (
        <span className="font-mono">{formatCurrency(item.inventoryUsd)}</span>
      )
    },
    { 
      header: 'Edge (bps)', 
      accessor: (item: PairMetrics) => (
        <span className={`font-mono ${item.projectedNetEdgeBps >= 0 ? 'text-green-500' : 'text-red-500'}`}>
          {item.projectedNetEdgeBps >= 0 ? '+' : ''}{item.projectedNetEdgeBps.toFixed(1)}
        </span>
      )
    },
    { 
      header: 'Status', 
      accessor: (item: PairMetrics) => <StatusChip status={item.status} />
    },
  ];

  const getEventIcon = (type: OrderEvent['type']) => {
    switch (type) {
      case 'FILL': return <ArrowUpRight className="w-4 h-4 text-green-500" />;
      case 'ORDER_PLACED': return <Plus className="w-4 h-4 text-blue-500" />;
      case 'MODE_SWITCH': return <Pause className="w-4 h-4 text-yellow-500" />;
      default: return <Activity className="w-4 h-4 text-gray-400" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <KpiCard
          title="Bankroll"
          value={formatCurrency(kpis?.bankrollUsd || 0)}
          delta="+2.3% today"
          deltaType="positive"
          icon={<TrendingUp className="w-4 h-4 text-green-500" />}
        />
        
        <KpiCard
          title="Daily PnL"
          value={formatCurrency(kpis?.dailyPnlUsd || 0)}
          delta="Net after fees"
          deltaType={kpis?.dailyPnlUsd && kpis.dailyPnlUsd > 0 ? "positive" : "negative"}
          icon={<DollarSign className="w-4 h-4 text-green-500" />}
        />
        
        <KpiCard
          title="Fees Today"
          value={formatCurrency(kpis?.feesTodayUsd || 0)}
          delta="2.67% of PnL"
          deltaType="neutral"
          icon={<Receipt className="w-4 h-4 text-yellow-500" />}
        />
        
        <KpiCard
          title="Active Pairs"
          value={kpis?.activePairs?.toString() || '0'}
          delta={`${kpis?.modeCounts.RANGE || 0}R / ${kpis?.modeCounts.TREND || 0}T`}
          deltaType="neutral"
          icon={<Activity className="w-4 h-4 text-blue-500" />}
        />
      </div>

      {/* Live Trading Panel */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader className="border-b border-dark-700">
          <div className="flex items-center justify-between">
            <CardTitle>Live Trading Panel</CardTitle>
            <div className="flex items-center space-x-2">
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
              <span className="text-sm text-gray-400">Real-time</span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable 
            data={pairs || []}
            columns={pairsColumns}
            loading={pairsLoading}
            emptyMessage="No active trading pairs"
          />
        </CardContent>
      </Card>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* PnL Chart */}
        <Card className="lg:col-span-2 border-dark-700 bg-dark-800">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>PnL (Last 60 min)</CardTitle>
              <div className="flex space-x-2">
                <Button size="sm" variant="default">1H</Button>
                <Button size="sm" variant="outline">6H</Button>
                <Button size="sm" variant="outline">24H</Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-48 flex items-center justify-center">
              {pnlData.length > 1 ? (
                <Sparkline 
                  data={pnlData} 
                  width={400} 
                  height={150}
                  className="w-full"
                />
              ) : (
                <div className="text-gray-400">Waiting for PnL data...</div>
              )}
            </div>
            <div className="mt-4 text-center">
              <p className="text-2xl font-bold text-green-500 font-mono">
                {formatCurrency(kpis?.dailyPnlUsd || 0)}
              </p>
              <p className="text-sm text-gray-400">Net cumulative PnL</p>
            </div>
          </CardContent>
        </Card>

        {/* Mode Distribution */}
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Mode Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <div className="flex items-center space-x-2">
                  <div className="w-3 h-3 bg-green-500 rounded-full"></div>
                  <span className="text-sm">Range</span>
                </div>
                <span className="text-sm font-mono">
                  {kpis?.modeCounts.RANGE || 0} ({Math.round(((kpis?.modeCounts.RANGE || 0) / (kpis?.activePairs || 1)) * 100)}%)
                </span>
              </div>
              <div className="flex justify-between items-center">
                <div className="flex items-center space-x-2">
                  <div className="w-3 h-3 bg-blue-500 rounded-full"></div>
                  <span className="text-sm">Trend</span>
                </div>
                <span className="text-sm font-mono">
                  {kpis?.modeCounts.TREND || 0} ({Math.round(((kpis?.modeCounts.TREND || 0) / (kpis?.activePairs || 1)) * 100)}%)
                </span>
              </div>
              <div className="flex justify-between items-center">
                <div className="flex items-center space-x-2">
                  <div className="w-3 h-3 bg-gray-500 rounded-full"></div>
                  <span className="text-sm">Pause</span>
                </div>
                <span className="text-sm font-mono">
                  {kpis?.modeCounts.PAUSE || 0} ({Math.round(((kpis?.modeCounts.PAUSE || 0) / (kpis?.activePairs || 1)) * 100)}%)
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Activity Stream */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader className="border-b border-dark-700">
          <div className="flex items-center justify-between">
            <CardTitle>Recent Activity</CardTitle>
            <Button variant="link" className="text-blue-500 hover:text-blue-400">
              View All →
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-6 space-y-4">
          {liveEvents.slice(0, 5).map((event) => (
            <div key={event.id} className="flex items-center space-x-4 p-3 bg-dark-700 rounded-xl">
              <div className="w-8 h-8 bg-opacity-20 rounded-full flex items-center justify-center">
                {getEventIcon(event.type)}
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium">
                  {event.type} - {event.pairId}
                </p>
                <p className="text-xs text-gray-400">
                  {event.type === 'FILL' && event.pnlAfterFees && (
                    `${event.side === 'buy' ? 'Bought' : 'Sold'} @ ${formatPrice(event.price || 0)} (${event.pnlAfterFees >= 0 ? '+' : ''}${formatCurrency(event.pnlAfterFees)} PnL)`
                  )}
                  {event.type === 'ORDER_PLACED' && (
                    `${event.side} order @ ${formatPrice(event.price || 0)} (${event.mode} mode)`
                  )}
                  {event.type === 'MODE_SWITCH' && (
                    `Switched to ${event.mode} (${event.reason})`
                  )}
                </p>
              </div>
              <span className="text-xs text-gray-400 font-mono">
                {formatTime(event.ts)}
              </span>
            </div>
          ))}
          
          {liveEvents.length === 0 && (
            <div className="text-center text-gray-400 py-8">
              Waiting for live activity...
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
