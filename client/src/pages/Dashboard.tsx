import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  TrendingUp, 
  DollarSign, 
  Receipt, 
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  Plus,
  Pause,
  Play,
  Settings,
  RefreshCw,
  AlertTriangle,
  CheckCircle
} from 'lucide-react';
import { KpiCard } from '@/components/KpiCard';
import { StatusChip } from '@/components/StatusChip';
import { DataTable } from '@/components/DataTable';
import { Sparkline } from '@/components/Sparkline';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { formatCurrency, formatCurrencyFull, formatBps, formatPrice, formatTime, formatNumber } from '@/lib/format';
import { PairMetrics, OrderEvent } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { 
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Portfolio } from '@/components/Portfolio';

export default function Dashboard() {
  const [liveEvents, setLiveEvents] = useState<OrderEvent[]>([]);
  const [pnlData, setPnlData] = useState<number[]>([]);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showEod, setShowEod] = useState(false);
  const [showSod, setShowSod] = useState(false);
  const [showSweep, setShowSweep] = useState(false);
  const [health, setHealth] = useState<any>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [sweepData, setSweepData] = useState<{ totalUsd?: number; over?: number; under?: number; policy?: any } | null>(null);

  // Fetch KPIs
  const { data: kpis, isLoading: kpisLoading } = useQuery({
    queryKey: ['/api/kpis'],
    queryFn: () => api.getKpis(),
    refetchInterval: 5000,
  });

  // Derived metrics with safe fallbacks
  const grossPnl = React.useMemo(() => {
    if (kpis && kpis.grossPnlUsd != null) return Number(kpis.grossPnlUsd);
    return Number(kpis?.dailyPnlUsd || 0) + Number(kpis?.feesTodayUsd || 0);
  }, [kpis]);

  // Paper trading toggle mutation
  const togglePaperTrading = useMutation({
    mutationFn: () => fetch('/api/admin/toggle-paper', { method: 'POST' }).then(res => res.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
    },
  });

  // Set bankroll mutation
  const setBankroll = useMutation({
    mutationFn: (bankroll: number) => 
      fetch('/api/admin/set-bankroll', { 
        method: 'POST', 
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankrollUsd: bankroll })
      }).then(res => res.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
    },
  });

  // Pull venue portfolio via admin status (localhost only)
  const { data: adminStatus } = useQuery({
    queryKey: ['/api/admin/status'],
    queryFn: () => fetch('/api/admin/status').then(r => r.json()),
    refetchInterval: 10000,
    enabled: true,
  });

  // Reset daily stats mutation
  const resetDaily = useMutation({
    mutationFn: () => fetch('/api/admin/reset-daily', { method: 'POST' }).then(res => res.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
      queryClient.invalidateQueries({ queryKey: ['/api/trades'] });
    },
  });

  // Complete reset mutation
  const resetAll = useMutation({
    mutationFn: () => fetch('/api/admin/reset-all', { method: 'POST' }).then(res => res.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
      queryClient.invalidateQueries({ queryKey: ['/api/trades'] });
    },
  });

  // Reset session mutation (fresh session clock)
  const resetSession = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/reset-session', { method: 'POST' });
      if (!res.ok) throw new Error('Reset session failed');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
      toast({ title: 'Session Reset', description: 'Session clock reset. Fresh tracking started.' });
    },
    onError: (e: any) => {
      toast({ title: 'Reset Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
    }
  });

  // Refresh discovery mutation
  const refreshDiscovery = useMutation({
    mutationFn: () => fetch('/api/admin/refresh-discovery', { method: 'POST' }).then(res => res.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/pairs'] });
      queryClient.invalidateQueries({ queryKey: ['/api/kpis'] });
    },
  });

  // Pause / Resume mutations
  const pauseAll = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/pause-all', { method: 'POST' });
      if (!res.ok) throw new Error('Pause failed');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Trading Paused', description: 'All trading activity paused.' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/status'] });
    },
    onError: (e: any) => {
      toast({ title: 'Pause Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
    }
  });

  const resumeAll = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/resume-all', { method: 'POST' });
      if (!res.ok) throw new Error('Resume failed');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Trading Resumed', description: 'Live trading resumed.' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/status'] });
    },
    onError: (e: any) => {
      toast({ title: 'Resume Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
    }
  });

  const sweepPreview = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/sweep-preview');
      if (!res.ok) throw new Error('Sweep preview failed');
      return res.json();
    },
    onSuccess: (data) => {
      setSweepData(data);
      setShowSweep(true);
    },
    onError: (e: any) => {
      toast({ title: 'Sweep Preview Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
    }
  });

  const openEod = async () => {
    try {
      await pauseAll.mutateAsync();
      setShowEod(true);
    } catch (e: any) {
      toast({ title: 'Pause Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
    }
  };

  const loadHealth = async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      setHealth(data);
    } catch {}
    setHealthLoading(false);
  };

  // Trade columns for Live Trading Panel (match DataTable API: `accessor`)
  const tradeColumns = [
    {
      header: 'Time',
      accessor: (t: any) => (
        <div className="flex items-center space-x-1">
          <Clock className="w-3 h-3 text-gray-400" />
          <span className="text-xs font-mono">
            {t?.timestamp ? new Date(t.timestamp).toLocaleTimeString() : '—'}
          </span>
        </div>
      ),
      className: 'w-28'
    },
    {
      header: 'Pair',
      accessor: (t: any) => (
        <span className="text-sm font-medium">{t?.pairId || 'N/A'}</span>
      ),
      className: 'w-32'
    },
    {
      header: 'Side',
      accessor: (t: any) => (
        <div className="flex items-center space-x-1">
          {t?.side === 'buy' ? (
            <ArrowUpRight className="w-3 h-3 text-green-500" />
          ) : (
            <ArrowDownRight className="w-3 h-3 text-red-500" />
          )}
          <span className={`text-xs font-medium ${t?.side === 'buy' ? 'text-green-500' : 'text-red-500'}`}>
            {t?.side ? String(t.side).toUpperCase() : 'N/A'}
          </span>
        </div>
      ),
      className: 'w-20'
    },
    {
      header: 'Price',
      accessor: (t: any) => (
        <span className="text-sm font-mono">${formatPrice(Number(t?.price || 0))}</span>
      ),
      className: 'w-24'
    },
    {
      header: 'Size',
      accessor: (t: any) => (
        <span className="text-sm font-mono">{formatNumber(Number(t?.size || 0))}</span>
      ),
      className: 'w-24'
    },
    {
      header: 'Trade PnL',
      accessor: (t: any) => {
        const pnl = Number(t?.tradePnl || 0);
        const isPositive = pnl > 0;
        return (
          <div className="flex items-center space-x-1">
            <DollarSign className={`w-3 h-3 ${isPositive ? 'text-green-500' : 'text-red-500'}`} />
            <span className={`text-sm font-mono font-medium ${isPositive ? 'text-green-500' : 'text-red-500'}`}>
              {formatCurrency(pnl)}
            </span>
          </div>
        );
      },
      className: 'w-28'
    },
    {
      header: 'Fees',
      accessor: (t: any) => (
        <span className="text-xs text-gray-400 font-mono">{formatCurrency(Number(t?.tradeFees || 0))}</span>
      ),
      className: 'w-20'
    },
    {
      header: 'Mode',
      accessor: (t: any) => (
        <StatusChip status={t?.mode} />
      ),
      className: 'w-24'
    },
  ];

  // Fetch pairs
  const { data: pairs, isLoading: pairsLoading } = useQuery({
    queryKey: ['/api/pairs'],
    queryFn: () => api.listPairs(),
    refetchInterval: 3000,
  });

  // Fetch recent trades
  const { data: trades, isLoading: tradesLoading, error: tradesError } = useQuery({
    queryKey: ['/api/trades'],
    queryFn: () => api.listTrades(20), // Get last 20 trades
    refetchInterval: 2000, // Refresh more frequently
  });

  // Debug: Log trades data
  console.log('Trades data:', trades);
  console.log('Trades loading:', tradesLoading);
  console.log('Trades error:', tradesError);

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

        // On live order activity, refresh venue bankroll immediately
        if (message.type === 'ORDER_PLACED' || message.type === 'FILL') {
          queryClient.invalidateQueries({ queryKey: ['/api/admin/status'] });
        }
      } else if ((message as any)?.type === 'venue-update') {
        queryClient.invalidateQueries({ queryKey: ['/api/admin/status'] });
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
      {/* Paper Trading Status */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <CardTitle className="text-lg">Trading Status</CardTitle>
              <Badge variant={kpis?.isPaperTrading ? "secondary" : "destructive"} className="flex items-center space-x-1">
                {kpis?.isPaperTrading ? (
                  <>
                    <CheckCircle className="w-3 h-3" />
                    <span>Paper Trading</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3 h-3" />
                    <span>LIVE Trading</span>
                  </>
                )}
              </Badge>
            </div>
            <div className="flex items-center space-x-2">
              <Button
                size="sm"
                variant="destructive"
                onClick={openEod}
              >
                <Pause className="w-4 h-4 mr-1" />
                End of Day
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => sweepPreview.mutate()}
                disabled={sweepPreview.isPending}
              >
                {sweepPreview.isPending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Receipt className="w-4 h-4 mr-1" />
                    Sweep Now
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={() => setShowSod(true)}
              >
                <Play className="w-4 h-4 mr-1" />
                Start of Day
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => pauseAll.mutate()}
                disabled={pauseAll.isPending}
              >
                {pauseAll.isPending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Pause className="w-4 h-4 mr-1" />
                    Pause All
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={() => resumeAll.mutate()}
                disabled={resumeAll.isPending}
              >
                {resumeAll.isPending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Play className="w-4 h-4 mr-1" />
                    Resume All
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <KpiCard
          title="Bankroll"
          value={formatCurrency(kpis?.bankrollUsd || 0)}
          delta={`${kpis?.dailyPnlPercent ? (kpis.dailyPnlPercent >= 0 ? '+' : '') + kpis.dailyPnlPercent.toFixed(2) : '0'}% today`}
          deltaType={kpis?.dailyPnlPercent && kpis.dailyPnlPercent > 0 ? "positive" : "negative"}
          icon={<DollarSign className="w-4 h-4 text-green-500" />}
        />
        <KpiCard
          title="Daily P&L"
          value={formatCurrency(kpis?.dailyPnlUsd || 0)}
          delta={`${kpis?.feesTodayUsd ? formatCurrency(kpis.feesTodayUsd) : '$0.00'} fees`}
          deltaType="neutral"
          icon={<TrendingUp className="w-4 h-4 text-green-500" />}
        />
        <KpiCard
          title="Active Pairs"
          value={kpis?.activePairs?.toString() || '0'}
          delta={`${kpis?.totalTrades || 0} trades today`}
          deltaType="neutral"
          icon={<Activity className="w-4 h-4 text-blue-500" />}
        />
        <KpiCard
          title="Win Rate"
          value={`${kpis?.winRate ? kpis.winRate.toFixed(1) : '0'}%`}
          delta={`${kpis?.winningTrades || 0} wins / ${kpis?.totalTrades || 0} total`}
          deltaType="neutral"
          icon={<Receipt className="w-4 h-4 text-yellow-500" />}
        />
      </div>

      {/* Session KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <KpiCard
          title="Session P&L (Realized)"
          value={formatCurrency(kpis?.sessionRealizedPnlUsd || 0)}
          delta={`since ${kpis?.sessionStartTime ? new Date(kpis.sessionStartTime).toLocaleTimeString() : 'start'}`}
          deltaType={(kpis?.sessionRealizedPnlUsd || 0) >= 0 ? 'positive' : 'negative'}
          icon={<Receipt className="w-4 h-4 text-yellow-500" />}
        />
        <KpiCard
          title="Session P&L (Unrealized)"
          value={formatCurrency(kpis?.sessionUnrealizedPnlUsd || 0)}
          delta={`${(kpis?.sessionRuntimeHours ?? 0).toFixed(2)}h runtime`}
          deltaType={(kpis?.sessionUnrealizedPnlUsd || 0) >= 0 ? 'positive' : 'negative'}
          icon={<Activity className="w-4 h-4 text-blue-500" />}
        />
      </div>

      {/* Portfolio Positions */}
      <Portfolio />

      {/* EOD Dialog */}
      <AlertDialog open={showEod} onOpenChange={setShowEod}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End of Day Procedure</AlertDialogTitle>
            <AlertDialogDescription>
              We paused trading. Next steps:
              <br />
              1) Check queue is empty
              <br />
              2) Cancel open orders in Definitive (if any)
              <br />
              3) Swap any non-USDC assets back to USDC; leave 0.2–0.5 SOL
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Button size="sm" variant="outline" onClick={loadHealth} disabled={healthLoading}>
              {healthLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Check Health'}
            </Button>
            <div className="text-xs font-mono text-gray-400">
              {health ? (
                <>
                  <div>pending: {health?.adapter?.queue?.pending ?? '—'}</div>
                  <div>running: {health?.adapter?.queue?.running ?? '—'}</div>
                </>
              ) : (
                <div>—</div>
              )}
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            <AlertDialogAction onClick={() => setShowEod(false)}>Done</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* SOD Dialog */}
      <AlertDialog open={showSod} onOpenChange={setShowSod}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start of Day</AlertDialogTitle>
            <AlertDialogDescription>
              Ensure vault is mostly USDC with 0.2–0.5 SOL for fees. When ready, resume trading.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await resumeAll.mutateAsync();
                  setShowSod(false);
                } catch (e: any) {
                  toast({ title: 'Resume Failed', description: e?.message || 'Unknown error', variant: 'destructive' });
                }
              }}
            >
              Resume Trading
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Sweep Preview Dialog */}
      <AlertDialog open={showSweep} onOpenChange={setShowSweep}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sweep Preview</AlertDialogTitle>
            <AlertDialogDescription>
              Venue: {sweepData?.totalUsd != null ? `$${Number(sweepData.totalUsd).toFixed(2)}` : '—'}
              <br />
              Over: {sweepData?.over != null ? `$${Number(sweepData.over).toFixed(2)}` : '—'}
              <br />
              Under: {sweepData?.under != null ? `$${Number(sweepData.under).toFixed(2)}` : '—'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            <AlertDialogAction onClick={() => setShowSweep(false)}>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Live Trading Panel */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader className="border-b border-dark-700">
          <div className="flex items-center justify-between">
            <CardTitle>Live Trading Panel</CardTitle>
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                <span className="text-sm text-gray-400">Real-time</span>
              </div>
              <div className="flex items-center space-x-4 text-sm">
                <div className="flex items-center space-x-1">
                  <span className="text-gray-400">Last Update:</span>
                  <span className="font-mono">{kpis?.lastUpdated ? new Date(kpis.lastUpdated).toLocaleTimeString() : 'N/A'}</span>
                </div>
                <div className="flex items-center space-x-1">
                  <span className="text-gray-400">Trades Today:</span>
                  <span className="font-mono">{trades?.length || 0}</span>
                </div>
                <div className="flex items-center space-x-1">
                  <span className="text-gray-400">Winning:</span>
                  <span className="font-mono">{trades?.filter(t => t.tradePnl > 0).length || 0}</span>
                </div>
                <div>
                  <Button size="sm" variant="secondary" onClick={() => resetSession.mutate()} disabled={resetSession.isPending}>
                    {resetSession.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Reset Session'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="max-h-96 overflow-auto">
            <DataTable 
              data={trades || []}
              columns={tradeColumns}
              loading={tradesLoading}
              emptyMessage="No trades today - waiting for bot activity..."
            />
          </div>
          
          {/* Debug panel - remove this later */}
          <div className="p-4 border-t border-dark-700 bg-dark-900">
            <details className="text-xs">
              <summary className="cursor-pointer text-gray-400">Debug: Trades Status</summary>
              <div className="mt-2 text-gray-500 space-y-1">
                <div>Loading: {tradesLoading ? 'Yes' : 'No'}</div>
                <div>Error: {tradesError ? tradesError.message : 'None'}</div>
                <div>Trades count: {trades?.length || 0}</div>
                {trades && trades.length > 0 && (
                  <div>
                    <div>Sample trade:</div>
                    <pre className="text-xs overflow-auto max-h-32">
                      {JSON.stringify(trades[0], null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </details>
          </div>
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

        {/* Session Summary */}
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Session Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between"><span>Session start</span><span className="font-mono">{kpis?.sessionStartTime ? new Date(kpis.sessionStartTime).toLocaleString() : '—'}</span></div>
              <div className="flex justify-between"><span>Runtime</span><span className="font-mono">{(kpis?.sessionRuntimeHours ?? 0).toFixed(2)} h</span></div>
              <div className="flex justify-between"><span>Realized P&L</span><span className={`font-mono ${Number(kpis?.sessionRealizedPnlUsd || 0) >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(kpis?.sessionRealizedPnlUsd || 0)}</span></div>
              <div className="flex justify-between"><span>Unrealized P&L</span><span className={`font-mono ${Number(kpis?.sessionUnrealizedPnlUsd || 0) >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(kpis?.sessionUnrealizedPnlUsd || 0)}</span></div>
              <div className="flex justify-between border-t border-dark-700 pt-2"><span>Total P&L</span><span className={`font-mono ${Number((kpis?.sessionTotalPnlUsd ?? 0)) >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(kpis?.sessionTotalPnlUsd || 0)}</span></div>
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
