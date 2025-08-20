import React from 'react';
import { Mode } from '@/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ModeSelectorProps {
  value: Mode;
  onChange: (mode: Mode) => void;
  disabled?: boolean;
  className?: string;
}

export function ModeSelector({ value, onChange, disabled, className }: ModeSelectorProps) {
  const modes: { mode: Mode; label: string; color: string }[] = [
    { mode: 'RANGE', label: 'Range', color: 'bg-green-500' },
    { mode: 'TREND', label: 'Trend', color: 'bg-blue-500' },
    { mode: 'PAUSE', label: 'Pause', color: 'bg-gray-500' },
  ];

  return (
    <div className={cn("flex space-x-1", className)}>
      {modes.map(({ mode, label, color }) => (
        <Button
          key={mode}
          size="sm"
          variant={value === mode ? "default" : "outline"}
          onClick={() => onChange(mode)}
          disabled={disabled}
          className={cn(
            "px-3 py-1 text-xs",
            value === mode && color
          )}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
