import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, TrendingUp, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { HeatmapChart } from '@/components/HeatmapChart';
import { DataTable } from '@/components/DataTable';
import { api } from '@/lib/api';
import { formatCurrency, formatPercent } from '@/lib/format';

// Mock heatmap data
const mockHeatmapData = Array.from({ length: 7 }, (_, day) =>
  Array.from({ length: 24 }, (_, hour) => ({
    hour,
    day,
    value: Math.random() * 40 - 20, // Random PnL between -20 and +20
  }))
).flat();

const mockFeeData = [
  { pair: 'BONK/SOL', grossPnl: 45.23, fees: 12.34, feePercent: 27.3 },
  { pair: 'WIF/SOL', grossPnl: 67.89, fees: 8.92, feePercent: 13.1 },
  { pair: 'PEPE/ETH', grossPnl: 23.45, fees: 15.67, feePercent: 66.8 },
  { pair: 'DOGE/ETH', grossPnl: 89.12, fees: 6.78, feePercent: 7.6 },
];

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

  const feeColumns = [
    { header: 'Pair', accessor: 'pair' as const },
    { 
      header: 'Gross PnL', 
      accessor: (item: typeof mockFeeData[0]) => formatCurrency(item.grossPnl)
    },
    { 
      header: 'Fees Paid', 
      accessor: (item: typeof mockFeeData[0]) => formatCurrency(item.fees)
    },
    { 
      header: 'Fee %', 
      accessor: (item: typeof mockFeeData[0]) => (
        <span className={item.feePercent > 30 ? 'text-red-500' : item.feePercent > 15 ? 'text-yellow-500' : 'text-green-500'}>
          {formatPercent(item.feePercent)}
        </span>
      )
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
            <p className="text-2xl font-bold">73.2%</p>
            <p className="text-sm text-green-500 mt-1">+2.1% vs last week</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Avg Trade PnL</h3>
              <BarChart3 className="w-4 h-4 text-blue-500" />
            </div>
            <p className="text-2xl font-bold">$12.47</p>
            <p className="text-sm text-gray-400 mt-1">Per winning trade</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Sharpe Ratio</h3>
              <TrendingUp className="w-4 h-4 text-green-500" />
            </div>
            <p className="text-2xl font-bold">2.34</p>
            <p className="text-sm text-green-500 mt-1">Excellent</p>
          </CardContent>
        </Card>
      </div>

      {/* Heatmap and Fee Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <HeatmapChart 
          data={mockHeatmapData}
          title="PnL by Hour of Day × Day of Week"
        />
        
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Fee Analysis by Pair</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable 
              data={mockFeeData}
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
