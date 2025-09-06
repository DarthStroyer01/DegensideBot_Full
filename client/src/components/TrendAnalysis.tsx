import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Badge } from './ui/badge';

interface TrendData {
  symbol: string;
  priceChange: number;
  volume: number;
  liquidity: number;
  marketCap: number;
  trendScore: number;
  reasons: string[];
}

interface TrendAnalysisProps {
  trends: TrendData[];
}

export function TrendAnalysis({ trends }: TrendAnalysisProps) {
  const getTrendColor = (score: number) => {
    if (score >= 3) return 'bg-green-500';
    if (score >= 1) return 'bg-blue-500';
    if (score >= 0) return 'bg-yellow-500';
    if (score >= -1) return 'bg-orange-500';
    return 'bg-red-500';
  };

  const getTrendLabel = (score: number) => {
    if (score >= 3) return 'Strong Buy';
    if (score >= 1) return 'Buy';
    if (score >= 0) return 'Neutral';
    if (score >= -1) return 'Weak';
    return 'Avoid';
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trend Analysis</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {trends.map((trend) => (
            <div key={trend.symbol} className="border rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold">{trend.symbol}</h3>
                <div className="flex items-center gap-2">
                  <Badge className={getTrendColor(trend.trendScore)}>
                    {getTrendLabel(trend.trendScore)}
                  </Badge>
                  <span className="text-sm font-mono">
                    Score: {trend.trendScore}
                  </span>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">24h Change:</span>
                  <span className={`ml-2 ${trend.priceChange >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {trend.priceChange >= 0 ? '+' : ''}{trend.priceChange.toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Volume:</span>
                  <span className="ml-2">
                    ${(trend.volume / 1000).toFixed(0)}K
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Liquidity:</span>
                  <span className="ml-2">
                    ${(trend.liquidity / 1000).toFixed(0)}K
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Market Cap:</span>
                  <span className="ml-2">
                    ${(trend.marketCap / 1000000).toFixed(1)}M
                  </span>
                </div>
              </div>
              
              {trend.reasons.length > 0 && (
                <div className="mt-3">
                  <span className="text-muted-foreground text-sm">Reasons:</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {trend.reasons.map((reason, index) => (
                      <Badge key={index} variant="outline" className="text-xs">
                        {reason}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
