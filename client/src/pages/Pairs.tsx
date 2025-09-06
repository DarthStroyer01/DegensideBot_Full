import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Filter, Eye, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusChip } from '@/components/StatusChip';
import { Sparkline } from '@/components/Sparkline';
import { usePairsStore } from '@/store/pairs';
import { api } from '@/lib/api';
import { formatCurrency, formatBps, formatPrice } from '@/lib/format';
import { PairMetrics, Chain } from '@/types';

export default function Pairs() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChain, setSelectedChain] = useState<Chain | 'ALL' | ''>('');
  const [minVolume, setMinVolume] = useState('');
  const [maxSpread, setMaxSpread] = useState('');
  const [showDebug, setShowDebug] = useState(false);
  
  const { watchlist, addToWatchlist, removeFromWatchlist, isWatched } = usePairsStore();

  const filters = {
    query: searchQuery,
    ...(selectedChain && selectedChain !== "ALL" && { chain: selectedChain }),
    ...(minVolume && { minVolume: parseFloat(minVolume) }),
    ...(maxSpread && { maxSpread: parseFloat(maxSpread) }),
  };

  const { data: pairs, isLoading, refetch } = useQuery({
    queryKey: ['/api/pairs', filters],
    queryFn: () => api.listPairs(filters),
    refetchInterval: 30000,
  });

  const getQuickScore = (pair: PairMetrics) => {
    let score = 0;
    if (pair.projectedNetEdgeBps > 10) score += 2;
    else if (pair.projectedNetEdgeBps > 5) score += 1;
    
    if (pair.vol24hUsd > 1000000) score += 2;
    else if (pair.vol24hUsd > 500000) score += 1;
    
    if (pair.spreadBps < 100) score += 1;
    if (pair.depth2pctUsd > 50000) score += 1;
    
    if (score >= 5) return { color: 'text-green-500', label: 'Excellent' };
    if (score >= 3) return { color: 'text-yellow-500', label: 'Good' };
    return { color: 'text-red-500', label: 'Poor' };
  };

  const canTrade = (pair: PairMetrics) => {
    return pair.projectedNetEdgeBps >= 5 && 
           pair.spreadBps >= pair.makerFeeBps + 5 &&
           pair.status === 'OK';
  };

  return (
    <div className="space-y-6">
      {/* Filters */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Filter className="w-5 h-5" />
            <span>Pair Explorer</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="relative">
              <Input
                placeholder="Search pairs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
              <Search className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
            </div>
            
            <Select value={selectedChain || "ALL"} onValueChange={(value) => setSelectedChain(value === "ALL" ? "" : value as Chain | 'ALL')}>
              <SelectTrigger>
                <SelectValue placeholder="All Chains" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Chains</SelectItem>
                <SelectItem value="SOL">Solana</SelectItem>
                <SelectItem value="ETH">Ethereum</SelectItem>
                <SelectItem value="BSC">BSC</SelectItem>
                <SelectItem value="BASE">Base</SelectItem>
                <SelectItem value="ARBITRUM">Arbitrum</SelectItem>
              </SelectContent>
            </Select>
            
            <Input
              placeholder="Min Volume ($)"
              value={minVolume}
              onChange={(e) => setMinVolume(e.target.value)}
              type="number"
            />
            
            <Input
              placeholder="Max Spread (bps)"
              value={maxSpread}
              onChange={(e) => setMaxSpread(e.target.value)}
              type="number"
            />
            
            <Button onClick={() => refetch()}>
              Refresh
            </Button>
            <Button 
              variant="outline" 
              onClick={() => setShowDebug(!showDebug)}
            >
              {showDebug ? 'Hide' : 'Show'} Debug
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Pairs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {isLoading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="border-dark-700 bg-dark-800 animate-pulse">
              <CardContent className="p-6">
                <div className="h-32 bg-dark-700 rounded"></div>
              </CardContent>
            </Card>
          ))
        ) : pairs?.map((pair) => {
          const score = getQuickScore(pair);
          const tradeable = canTrade(pair);
          const watched = isWatched(pair.pairId);
          
          return (
            <Card key={pair.pairId} className="border-dark-700 bg-dark-800 hover:bg-dark-700/50 transition-colors">
              <CardContent className="p-6">
                {/* Header */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <div className="w-8 h-8 bg-orange-500 rounded-full flex items-center justify-center text-sm font-bold">
                      {pair.pairId.charAt(0)}
                    </div>
                    <div>
                      <h3 className="font-semibold">{pair.pairId}</h3>
                      <p className="text-xs text-gray-400">{pair.chain}</p>
                    </div>
                  </div>
                  <StatusChip status={pair.status} />
                </div>

                {/* Metrics */}
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-sm text-gray-400">Price</span>
                    <span className="font-mono">{formatPrice(pair.price)}</span>
                  </div>
                  
                  <div className="flex justify-between">
                    <span className="text-sm text-gray-400">24h Volume</span>
                    <span className="font-mono">{formatCurrency(pair.vol24hUsd)}</span>
                  </div>
                  
                  <div className="flex justify-between">
                    <span className="text-sm text-gray-400">Spread</span>
                    <span className="font-mono">{formatBps(pair.spreadBps)}</span>
                  </div>
                  
                  <div className="flex justify-between">
                    <span className="text-sm text-gray-400">Depth 2%</span>
                    <span className="font-mono">{formatCurrency(pair.depth2pctUsd)}</span>
                  </div>
                  
                  <div className="flex justify-between">
                    <span className="text-sm text-gray-400">Edge</span>
                    <span className={`font-mono ${pair.projectedNetEdgeBps >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                      {pair.projectedNetEdgeBps >= 0 ? '+' : ''}{formatBps(pair.projectedNetEdgeBps)}
                    </span>
                  </div>
                </div>

                {/* Score */}
                <div className="mt-4 pt-4 border-t border-dark-700">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-sm text-gray-400">Quick Score</span>
                    <span className={`text-sm font-medium ${score.color}`}>
                      {score.label}
                    </span>
                  </div>
                  
                  {/* Mini sparkline placeholder */}
                  <div className="h-8 bg-dark-700 rounded mb-3">
                    <Sparkline 
                      data={[pair.price * 0.98, pair.price * 1.01, pair.price * 0.99, pair.price]} 
                      width={200} 
                      height={32}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex space-x-2 mt-4">
                  <Button
                    size="sm"
                    variant={watched ? "secondary" : "outline"}
                    onClick={() => watched ? removeFromWatchlist(pair.pairId) : addToWatchlist(pair.pairId)}
                    className="flex-1"
                  >
                    <Eye className="w-4 h-4 mr-1" />
                    {watched ? 'Watching' : 'Watch'}
                  </Button>
                  
                  <Button
                    size="sm"
                    disabled={!tradeable}
                    variant={tradeable ? "default" : "secondary"}
                    className="flex-1"
                  >
                    <Play className="w-4 h-4 mr-1" />
                    Trade
                  </Button>
                </div>
                
                {!tradeable && (
                  <p className="text-xs text-yellow-500 mt-2 text-center">
                    {pair.projectedNetEdgeBps < 5 ? 'Edge too low' : 
                     pair.status !== 'OK' ? 'Pair not healthy' : 'Guard conditions not met'}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Debug Info */}
      {showDebug && (
        <Card className="border-dark-700 bg-dark-800">
          <CardHeader>
            <CardTitle>Debug Information</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 text-sm">
              <p><strong>Total Pairs:</strong> {pairs?.length || 0}</p>
              <p><strong>Loading:</strong> {isLoading ? 'Yes' : 'No'}</p>
              <p><strong>Filters:</strong> {JSON.stringify(filters, null, 2)}</p>
              {pairs && pairs.length > 0 && (
                <div>
                  <p><strong>Sample Pair:</strong></p>
                  <pre className="bg-dark-700 p-2 rounded text-xs overflow-auto">
                    {JSON.stringify(pairs[0], null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {pairs?.length === 0 && !isLoading && (
        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-8 text-center text-gray-400">
            <div className="space-y-4">
              <p>No pairs found matching your criteria. Try adjusting your filters.</p>
              <div className="text-sm">
                <p>Debug info:</p>
                <p>• Total pairs in database: {pairs?.length || 0}</p>
                <p>• Discovery may still be running...</p>
                <p>• Check server logs for discovery status</p>
              </div>
              <Button onClick={() => refetch()} variant="outline">
                Refresh Data
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
