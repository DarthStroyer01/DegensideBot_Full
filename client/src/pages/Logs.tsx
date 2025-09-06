import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Filter, RefreshCw, Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DataTable } from '@/components/DataTable';
import { StatusChip } from '@/components/StatusChip';
import { api } from '@/lib/api';
import { formatTime, formatCurrency, formatBps } from '@/lib/format';
import { OrderEvent, EventType } from '@/types';

export default function Logs() {
  const [filterType, setFilterType] = useState<EventType | 'ALL' | ''>('');
  const [filterPair, setFilterPair] = useState('');
  const [liveEvents, setLiveEvents] = useState<OrderEvent[]>([]);

  const [sinceIso, setSinceIso] = useState<string>('');

  const { data: logsData, isLoading, refetch } = useQuery({
    queryKey: ['/api/logs', filterType, filterPair, sinceIso],
    queryFn: () => api.listLogs({
      type: filterType && filterType !== 'ALL' ? filterType : undefined,
      side: undefined,
      since: sinceIso || undefined,
      limit: 100,
    }),
    refetchInterval: 10000,
  });

  // Set up live event stream
  useEffect(() => {
    const unsubscribe = api.streamLive((message) => {
      if ('type' in message) {
        setLiveEvents(prev => [message, ...prev.slice(0, 49)]); // Keep last 50
      }
    });

    return unsubscribe;
  }, []);

  const allEvents = [...liveEvents, ...(logsData?.events || [])].slice(0, 100);

  const filteredEvents = allEvents.filter(event => {
    if (filterType && filterType !== "ALL" && event.type !== filterType) return false;
    if (filterPair && !event.pairId.toLowerCase().includes(filterPair.toLowerCase())) return false;
    return true;
  });

  const handleExportCSV = () => {
    const headers = [
      'Timestamp',
      'Type',
      'Pair',
      'Mode',
      'Side',
      'Price',
      'Size',
      'Mid',
      'Spread (bps)',
      'Edge (bps)',
      'Fee (bps)',
      'Maker',
      'Reason',
      'Inventory Before',
      'Inventory After',
      'PnL After Fees'
    ];

    const csvContent = [
      headers.join(','),
      ...filteredEvents.map(event => [
        new Date(event.ts).toISOString(),
        event.type,
        event.pairId,
        event.mode,
        event.side || '',
        event.price || '',
        event.size || '',
        event.mid || '',
        event.spreadBps || '',
        event.projectedNetEdgeBps || '',
        event.feeBps || '',
        event.maker || '',
        event.reason || '',
        event.invBefore || '',
        event.invAfter || '',
        event.pnlAfterFees || ''
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `trading-logs-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  const getEventTypeColor = (type: EventType) => {
    switch (type) {
      case 'FILL': return 'text-green-500';
      case 'ORDER_PLACED': return 'text-blue-500';
      case 'ORDER_CANCELED': return 'text-yellow-500';
      case 'MODE_SWITCH': return 'text-purple-500';
      case 'RISK_TRIP': return 'text-red-500';
      case 'API_WARN': return 'text-orange-500';
      default: return 'text-gray-400';
    }
  };

  const columns = [
    { 
      header: 'Time', 
      accessor: (item: OrderEvent) => (
        <span className="font-mono text-sm">{formatTime(item.ts)}</span>
      )
    },
    { 
      header: 'Type', 
      accessor: (item: OrderEvent) => (
        <span className={`font-medium ${getEventTypeColor(item.type)}`}>
          {item.type}
        </span>
      )
    },
    { header: 'Pair', accessor: 'pairId' as const },
    { 
      header: 'Mode', 
      accessor: (item: OrderEvent) => <StatusChip status={item.mode} size="sm" />
    },
    { 
      header: 'Side', 
      accessor: (item: OrderEvent) => (
        <span className={`text-sm ${
          item.side === 'buy' ? 'text-green-500' : 
          item.side === 'sell' ? 'text-red-500' : 'text-gray-400'
        }`}>
          {item.side?.toUpperCase() || '-'}
        </span>
      )
    },
    { 
      header: 'Price', 
      accessor: (item: OrderEvent) => (
        <span className="font-mono text-sm">
          {item.price ? `$${item.price.toFixed(6)}` : '-'}
        </span>
      )
    },
    { 
      header: 'Size', 
      accessor: (item: OrderEvent) => (
        <span className="font-mono text-sm">
          {item.size ? item.size.toLocaleString() : '-'}
        </span>
      )
    },
    { 
      header: 'Spread', 
      accessor: (item: OrderEvent) => (
        <span className="font-mono text-sm">
          {item.spreadBps ? formatBps(item.spreadBps) : '-'}
        </span>
      )
    },
    { 
      header: 'Edge', 
      accessor: (item: OrderEvent) => (
        <span className={`font-mono text-sm ${
          item.projectedNetEdgeBps && item.projectedNetEdgeBps > 0 ? 'text-green-500' : 'text-red-500'
        }`}>
          {item.projectedNetEdgeBps ? formatBps(item.projectedNetEdgeBps) : '-'}
        </span>
      )
    },
    { 
      header: 'PnL', 
      accessor: (item: OrderEvent) => (
        <span className={`font-mono text-sm ${
          item.pnlAfterFees && item.pnlAfterFees > 0 ? 'text-green-500' : 
          item.pnlAfterFees && item.pnlAfterFees < 0 ? 'text-red-500' : 'text-gray-400'
        }`}>
          {item.pnlAfterFees ? formatCurrency(item.pnlAfterFees) : '-'}
        </span>
      )
    },
    { 
      header: 'Reason', 
      accessor: (item: OrderEvent) => (
        <span className="text-sm text-gray-400">
          {item.reason || '-'}
        </span>
      )
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filters and Controls */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Filter className="w-5 h-5" />
              <span>Activity Logs</span>
              <div className="flex items-center space-x-2 ml-4">
                <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                <span className="text-sm text-gray-400">Live Stream</span>
              </div>
            </div>
            <div className="flex space-x-2">
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh
              </Button>
              <Button variant="outline" size="sm" onClick={handleExportCSV}>
                <Download className="w-4 h-4 mr-2" />
                Export CSV
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Select value={filterType || "ALL"} onValueChange={(value) => setFilterType(value === "ALL" ? "" : value as EventType | 'ALL')}>
              <SelectTrigger>
                <SelectValue placeholder="All Event Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Event Types</SelectItem>
                <SelectItem value="ORDER_PLACED">Order Placed</SelectItem>
                <SelectItem value="ORDER_CANCELED">Order Canceled</SelectItem>
                <SelectItem value="FILL">Fill</SelectItem>
                <SelectItem value="MODE_SWITCH">Mode Switch</SelectItem>
                <SelectItem value="RISK_TRIP">Risk Trip</SelectItem>
                <SelectItem value="API_WARN">API Warning</SelectItem>
                <SelectItem value="PAUSE">Pause</SelectItem>
                <SelectItem value="RESUME">Resume</SelectItem>
              </SelectContent>
            </Select>
            
            <div className="relative">
              <Input
                placeholder="Filter by pair..."
                value={filterPair}
                onChange={(e) => setFilterPair(e.target.value)}
                className="pl-10"
              />
              <Search className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
            </div>

            <div className="flex items-center space-x-2">
              <Input
                type="datetime-local"
                value={sinceIso}
                onChange={(e) => setSinceIso(e.target.value)}
                className="text-sm"
              />
              <div className="text-sm text-gray-400 flex items-center">
                Showing {filteredEvents.length} of {allEvents.length} events
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Events Table */}
      <DataTable 
        data={filteredEvents}
        columns={columns}
        loading={isLoading}
        emptyMessage="No events match your filter criteria"
        className="text-sm"
      />

      {/* Live Events Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-green-500">
                {liveEvents.filter(e => e.type === 'FILL').length}
              </p>
              <p className="text-sm text-gray-400">Live Fills</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-blue-500">
                {liveEvents.filter(e => e.type === 'ORDER_PLACED').length}
              </p>
              <p className="text-sm text-gray-400">Orders Placed</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-yellow-500">
                {liveEvents.filter(e => e.type === 'ORDER_CANCELED').length}
              </p>
              <p className="text-sm text-gray-400">Cancellations</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-purple-500">
                {liveEvents.filter(e => e.type === 'MODE_SWITCH').length}
              </p>
              <p className="text-sm text-gray-400">Mode Changes</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
