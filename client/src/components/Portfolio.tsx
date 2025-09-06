import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';

// Simple formatting functions
const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

const formatPercent = (value: number) => {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
};

interface PortfolioPosition {
  symbol: string;
  amount: number;
  usdValue: number;
  profitAndLoss: number;
  profitAndLossPercent: number;
  entryPrice?: string;
  currentPrice: number;
  chain: string;
}

interface PortfolioData {
  positions: PortfolioPosition[];
  totalValue: number;
  totalPnl: number;
  totalPnlPercent: number;
  lastUpdated: string;
}

export function Portfolio() {
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPortfolio = async () => {
    try {
      setLoading(true);
      setError(null);
      
      // Add timeout to prevent hanging
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Request timeout')), 10000)
      );
      
      const dataPromise = api.getPortfolio();
      const data = await Promise.race([dataPromise, timeoutPromise]) as PortfolioData;
      
      setPortfolio(data);
    } catch (err) {
      console.error('Portfolio fetch error:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch portfolio');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPortfolio();
    // Refresh every 30 seconds
    const interval = setInterval(fetchPortfolio, 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Portfolio Positions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-muted-foreground">Loading portfolio...</div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Portfolio Positions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-red-500">Error: {error}</div>
          <button 
            onClick={fetchPortfolio}
            className="mt-2 px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            Retry
          </button>
        </CardContent>
      </Card>
    );
  }

  if (!portfolio || portfolio.positions.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Portfolio Positions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-muted-foreground">No positions found</div>
        </CardContent>
      </Card>
    );
  }

  const getPnlColor = (pnl: number) => {
    if (pnl > 0) return 'text-green-600';
    if (pnl < 0) return 'text-red-600';
    return 'text-gray-600';
  };

  const getPnlBadgeVariant = (pnl: number) => {
    if (pnl > 0) return 'default' as const;
    if (pnl < 0) return 'destructive' as const;
    return 'secondary' as const;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex justify-between items-center">
          Portfolio Positions
          <div className="text-sm text-muted-foreground">
            Last updated: {new Date(portfolio.lastUpdated).toLocaleTimeString()}
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Portfolio Summary */}
        <div className="grid grid-cols-3 gap-4 mb-6 p-4 bg-muted rounded-lg">
          <div className="text-center">
            <div className="text-2xl font-bold">{formatCurrency(portfolio.totalValue)}</div>
            <div className="text-sm text-muted-foreground">Total Value</div>
          </div>
          <div className="text-center">
            <div className={`text-2xl font-bold ${getPnlColor(portfolio.totalPnl)}`}>
              {formatCurrency(portfolio.totalPnl)}
            </div>
            <div className="text-sm text-muted-foreground">Total P&L</div>
          </div>
          <div className="text-center">
            <div className={`text-2xl font-bold ${getPnlColor(portfolio.totalPnlPercent)}`}>
              {formatPercent(portfolio.totalPnlPercent)}
            </div>
            <div className="text-sm text-muted-foreground">P&L %</div>
          </div>
        </div>

        {/* Positions List */}
        <div className="space-y-3">
          {portfolio.positions.map((position) => (
            <div key={position.symbol} className="flex items-center justify-between p-3 border rounded-lg">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{position.symbol}</span>
                  <Badge variant="outline" className="text-xs">
                    {position.chain}
                  </Badge>
                </div>
                <div className="text-sm text-muted-foreground">
                  {position.amount.toFixed(6)} @ {formatCurrency(position.currentPrice)}
                </div>
              </div>
              
              <div className="text-right">
                <div className="font-medium">{formatCurrency(position.usdValue)}</div>
                <div className="flex items-center gap-2">
                  <Badge variant={getPnlBadgeVariant(position.profitAndLoss)} className="text-xs">
                    {formatCurrency(position.profitAndLoss)}
                  </Badge>
                  <span className={`text-sm ${getPnlColor(position.profitAndLossPercent)}`}>
                    {formatPercent(position.profitAndLossPercent)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Refresh Button */}
        <div className="mt-4 text-center">
          <button 
            onClick={fetchPortfolio}
            className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm"
          >
            Refresh Portfolio
          </button>
        </div>
      </CardContent>
    </Card>
  );
}
