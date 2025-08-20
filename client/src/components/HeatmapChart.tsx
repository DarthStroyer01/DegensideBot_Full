import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface HeatmapData {
  hour: number;
  day: number;
  value: number;
}

interface HeatmapChartProps {
  data: HeatmapData[];
  title?: string;
  className?: string;
}

export function HeatmapChart({ data, title = "PnL Heatmap", className }: HeatmapChartProps) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const hours = Array.from({ length: 24 }, (_, i) => i);
  
  const getValue = (hour: number, day: number) => {
    const item = data.find(d => d.hour === hour && d.day === day);
    return item?.value || 0;
  };

  const getColor = (value: number) => {
    if (value > 20) return 'bg-green-500';
    if (value > 10) return 'bg-green-400';
    if (value > 0) return 'bg-green-300';
    if (value > -10) return 'bg-red-300';
    if (value > -20) return 'bg-red-400';
    return 'bg-red-500';
  };

  return (
    <Card className={`border-dark-700 bg-dark-800 ${className}`}>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-1">
          {days.map((day, dayIndex) => (
            <div key={day} className="flex items-center space-x-1">
              <div className="w-8 text-xs text-gray-400">{day}</div>
              <div className="flex space-x-px">
                {hours.map((hour) => {
                  const value = getValue(hour, dayIndex);
                  return (
                    <div
                      key={`${day}-${hour}`}
                      className={`w-3 h-3 rounded-sm ${getColor(value)}`}
                      title={`${day} ${hour}:00 - $${value.toFixed(2)}`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
          <div className="flex items-center space-x-1 text-xs text-gray-400 mt-2">
            <div className="w-8"></div>
            <div className="flex justify-between w-full">
              <span>00</span>
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>24</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
