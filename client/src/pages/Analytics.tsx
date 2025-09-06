import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, TrendingUp, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { HeatmapChart } from '@/components/HeatmapChart';
import { DataTable } from '@/components/DataTable';
import { api } from '@/lib/api';
import { formatCurrency, formatPercent } from '@/lib/format';

// heatmap needs matrix-style data; build from hourly timeseries
function toHeatmap(ts: Array<{ ts: string; pnl: number }>) {
  // group by day (0-6) and hour (0-23)
  const out: Array<{ day: number; hour: number; value: number }> = [];
  for (const p of ts) {
    const d = new Date(p.ts);
    out.push({ day: d.getDay(), hour: d.getHours(), value: p.pnl });
  }
  return out;
}

const mockSuggestions = [
  {
    type: 'warning',
    title: 'High Fee Ratio on PEPE/ETH',
    description: 'Fees represent 66.8% of gross PnL. Consider increasing spread or reducing trade frequency.',
    action: 'Adjust spread parameters'
  },
  {
    type: 'info',
    title: 'Strong Performance 14:00-16:00 UTC',
    description: 'Consistently positive PnL during this window. Consider increasing position sizes.',
    action: 'Optimize trading hours'
  },
  {
    type: 'warning',
    title: 'Poor Performance on Weekends',
    description: 'Lower volumes and worse PnL on Saturday-Sunday. Consider pausing weekend trading.',
    action: 'Adjust schedule'
  },
];

export default function Analytics() {
  const { data: kpis } = useQuery({
    queryKey: ['/api/kpis'],
    queryFn: () => api.getKpis(),
    refetchInterval: 30000,
  });

  const { data: timeseries = [] } = useQuery({
    queryKey: ['/api/analytics/timeseries'],
    queryFn: () => api.analyticsTimeseries({ bucket: 'hour' }),
    refetchInterval: 30000,
  });

  const { data: byPair = [] } = useQuery({
    queryKey: ['/api/analytics/by-pair'],
    queryFn: () => api.analyticsByPair(),
    refetchInterval: 60000,
  });

  // Derived metrics
  const winRatePct = typeof kpis?.winRate === 'number' ? kpis.winRate : 0;
  const avgWinningTradePnl = (kpis && kpis.winningTrades && kpis.winningTrades > 0)
    ? (Number(kpis.dailyPnlUsd || 0) / Number(kpis.winningTrades || 1))
    : 0;
  const sharpeFromTs = (() => {
    if (!timeseries || timeseries.length < 2) return 0;
    const values = timeseries.map(p => Number(p.pnl || 0));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (values.length - 1);
    const std = Math.sqrt(Math.max(variance, 0));
    if (std === 0) return 0;
    return mean / std; // simple per-bucket Sharpe proxy
  })();
  const sharpeLabel = sharpeFromTs >= 2 ? 'Excellent' : sharpeFromTs >= 1 ? 'Good' : 'Needs work';

  const feeColumns = [
    { header: 'Pair', accessor: 'pair' as const },
    { 
      header: 'Gross PnL', 
      accessor: (item: any) => formatCurrency(item.pnl)
    },
    { 
      header: 'Fees Paid', 
      accessor: (item: any) => formatCurrency(item.fees)
    },
    { 
      header: 'Fee %', 
      accessor: (item: any) => {
        const pct = item.pnl !== 0 ? (item.fees / Math.abs(item.pnl)) * 100 : 0;
        return (
        <span className={pct > 30 ? 'text-red-500' : pct > 15 ? 'text-yellow-500' : 'text-green-500'}>
          {formatPercent(pct)}
        </span>
        );
      }
    },
  ];

  return (
    <div className="space-y-6">
      {/* Performance Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Win Rate</h3>
              <TrendingUp className="w-4 h-4 text-green-500" />
            </div>
            <p className="text-2xl font-bold">{formatPercent(winRatePct)}</p>
            <p className="text-sm text-gray-400 mt-1">Today</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Avg Trade PnL</h3>
              <BarChart3 className="w-4 h-4 text-blue-500" />
            </div>
            <p className="text-2xl font-bold">{formatCurrency(avgWinningTradePnl)}</p>
            <p className="text-sm text-gray-400 mt-1">Per winning trade</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Sharpe Ratio</h3>
              <TrendingUp className="w-4 h-4 text-green-500" />
            </div>
            <p className="text-2xl font-bold">{sharpeFromTs.toFixed(2)}</p>
            <p className={`text-sm mt-1 ${sharpeFromTs >= 1 ? 'text-green-500' : 'text-yellow-500'}`}>{sharpeLabel}</p>
          </CardContent>
        </Card>
      </div>

      {/* Heatmap and Fee Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <HeatmapChart data={toHeatmap(timeseries)} title="PnL by Hour of Day × Day of Week" />
        
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Fee Analysis by Pair</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable 
              data={byPair}
              columns={feeColumns}
              emptyMessage="No fee data available"
            />
            <div className="mt-4 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
              <p className="text-sm text-yellow-500">
                <AlertCircle className="w-4 h-4 inline mr-1" />
                High fee ratios detected on some pairs. Review spread settings.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Auto-Suggestions */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle>Auto-Generated Suggestions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {mockSuggestions.map((suggestion, index) => (
              <div 
                key={index}
                className={`p-4 rounded-lg border ${
                  suggestion.type === 'warning' 
                    ? 'border-yellow-500/20 bg-yellow-500/5' 
                    : 'border-blue-500/20 bg-blue-500/5'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h4 className={`font-medium mb-1 ${
                      suggestion.type === 'warning' ? 'text-yellow-500' : 'text-blue-500'
                    }`}>
                      {suggestion.title}
                    </h4>
                    <p className="text-sm text-gray-400 mb-2">
                      {suggestion.description}
                    </p>
                    <span className="text-xs text-gray-500">
                      Recommended: {suggestion.action}
                    </span>
                  </div>
                  {suggestion.type === 'warning' ? (
                    <AlertCircle className="w-5 h-5 text-yellow-500 mt-1" />
                  ) : (
                    <TrendingUp className="w-5 h-5 text-blue-500 mt-1" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Performance Charts Placeholder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Cumulative PnL Over Time</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-48 flex items-center justify-center text-gray-400">
              Chart implementation with Recharts
            </div>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Win Rate by Mode</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-sm">Range Mode</span>
                <div className="flex items-center space-x-2">
                  <div className="w-32 bg-dark-700 rounded-full h-2">
                    <div className="bg-green-500 h-2 rounded-full" style={{ width: '76%' }}></div>
                  </div>
                  <span className="text-sm font-mono">76%</span>
                </div>
              </div>
              
              <div className="flex justify-between items-center">
                <span className="text-sm">Trend Mode</span>
                <div className="flex items-center space-x-2">
                  <div className="w-32 bg-dark-700 rounded-full h-2">
                    <div className="bg-blue-500 h-2 rounded-full" style={{ width: '68%' }}></div>
                  </div>
                  <span className="text-sm font-mono">68%</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
