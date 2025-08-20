import React from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card } from '@/components/ui/card';

interface Column<T> {
  header: string;
  accessor: keyof T | ((item: T) => React.ReactNode);
  className?: string;
}

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  className?: string;
  emptyMessage?: string;
  loading?: boolean;
}

export function DataTable<T extends Record<string, any>>({ 
  data, 
  columns, 
  className,
  emptyMessage = "No data available",
  loading = false
}: DataTableProps<T>) {
  if (loading) {
    return (
      <Card className="border-dark-700 bg-dark-800">
        <div className="p-8 text-center text-gray-400">
          Loading...
        </div>
      </Card>
    );
  }

  if (data.length === 0) {
    return (
      <Card className="border-dark-700 bg-dark-800">
        <div className="p-8 text-center text-gray-400">
          {emptyMessage}
        </div>
      </Card>
    );
  }

  return (
    <Card className={`border-dark-700 bg-dark-800 overflow-hidden ${className}`}>
      <Table>
        <TableHeader className="bg-dark-700">
          <TableRow>
            {columns.map((column, index) => (
              <TableHead 
                key={index} 
                className={`text-gray-400 ${column.className || ''}`}
              >
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((item, rowIndex) => (
            <TableRow 
              key={rowIndex}
              className="border-dark-700 hover:bg-dark-700/50 transition-colors"
            >
              {columns.map((column, colIndex) => (
                <TableCell key={colIndex} className="text-sm">
                  {typeof column.accessor === 'function'
                    ? column.accessor(item)
                    : item[column.accessor]
                  }
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
