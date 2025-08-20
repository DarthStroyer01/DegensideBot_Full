import React from 'react';
import { cn } from '@/lib/utils';

interface StatusChipProps {
  status: 'OK' | 'HOSTILE' | 'COOLDOWN' | 'RANGE' | 'TREND' | 'PAUSE';
  size?: 'sm' | 'md';
  className?: string;
}

export function StatusChip({ status, size = 'sm', className }: StatusChipProps) {
  const variants = {
    OK: 'bg-green-500/20 text-green-500',
    HOSTILE: 'bg-red-500/20 text-red-500',
    COOLDOWN: 'bg-yellow-500/20 text-yellow-500',
    RANGE: 'bg-green-500/20 text-green-500',
    TREND: 'bg-blue-500/20 text-blue-500',
    PAUSE: 'bg-gray-500/20 text-gray-400',
  };

  const sizes = {
    sm: 'px-2 py-1 text-xs',
    md: 'px-3 py-1 text-sm',
  };

  return (
    <span 
      className={cn(
        'rounded-full font-medium',
        variants[status],
        sizes[size],
        className
      )}
    >
      {status}
    </span>
  );
}
