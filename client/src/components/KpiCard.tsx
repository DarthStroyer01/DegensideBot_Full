import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface KpiCardProps {
  title: string;
  value: string;
  delta?: string;
  deltaType?: 'positive' | 'negative' | 'neutral';
  icon?: React.ReactNode;
  className?: string;
}

export function KpiCard({ 
  title, 
  value, 
  delta, 
  deltaType = 'neutral', 
  icon, 
  className 
}: KpiCardProps) {
  const deltaColor = {
    positive: 'text-green-500',
    negative: 'text-red-500',
    neutral: 'text-gray-400'
  }[deltaType];

  return (
    <Card className={cn("border-dark-700 bg-dark-800", className)}>
      <CardContent className="p-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm text-gray-400">{title}</h3>
          {icon}
        </div>
        <p className="text-2xl font-bold font-mono">{value}</p>
        {delta && (
          <p className={cn("text-sm mt-1", deltaColor)}>{delta}</p>
        )}
      </CardContent>
    </Card>
  );
}
