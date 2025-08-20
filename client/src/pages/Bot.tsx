import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Settings, AlertTriangle, Save, RotateCcw, Download, Square } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useRiskStore } from '@/store/risk';
import { api } from '@/lib/api';

const riskConfigSchema = z.object({
  maxInventoryPctPerToken: z.number().min(1).max(50),
  minEdgeBps: z.number().min(0).max(100),
  atrMinPct: z.number().min(0.001).max(0.1),
  midMoveBps: z.number().min(1).max(100),
  quoteTtlMs: z.number().min(1000).max(30000),
  nLosses: z.number().min(1).max(10),
  cooldownMin: z.number().min(1).max(120),
  cancelAckMs: z.number().min(100).max(5000),
  throughBps: z.number().min(1).max(100),
  dailyLossCapPct: z.number().min(1).max(20),
  flattenOnCap: z.boolean(),
  rugKillPct: z.number().min(1).max(50),
  rugWindowMin: z.number().min(1).max(60),
});

export default function Bot() {
  const { config, updateConfig, resetConfig, isDirty, setDirty } = useRiskStore();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm({
    resolver: zodResolver(riskConfigSchema),
    defaultValues: config,
    values: config,
  });

  const saveMutation = useMutation({
    mutationFn: (data: typeof config) => api.updateRisk(data),
    onSuccess: (savedConfig) => {
      updateConfig(savedConfig);
      setDirty(false);
      toast({
        title: "Configuration Saved",
        description: "Risk configuration has been updated successfully.",
        variant: "default",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/risk'] });
    },
    onError: (error) => {
      toast({
        title: "Save Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: z.infer<typeof riskConfigSchema>) => {
    saveMutation.mutate(data);
  };

  const handleReset = () => {
    if (confirm('Are you sure you want to reset all risk settings to defaults?')) {
      resetConfig();
      form.reset();
      toast({
        title: "Configuration Reset",
        description: "All risk settings have been reset to defaults.",
      });
    }
  };

  const handleExport = () => {
    const dataStr = JSON.stringify(config, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `risk-config-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleKillSwitch = () => {
    if (confirm('EMERGENCY STOP: Are you sure you want to pause ALL trading pairs immediately?')) {
      toast({
        title: "Kill Switch Activated",
        description: "All trading pairs have been paused.",
        variant: "destructive",
      });
    }
  };

  React.useEffect(() => {
    const subscription = form.watch((value, { name }) => {
      if (name) {
        updateConfig({ [name]: value[name] });
      }
    });
    return () => subscription.unsubscribe();
  }, [form.watch, updateConfig]);

  return (
    <div className="space-y-6">
      {/* Emergency Controls */}
      <Card className="border-red-500/50 bg-red-500/5">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2 text-red-500">
            <AlertTriangle className="w-5 h-5" />
            <span>Emergency Controls</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-4">
            <Button 
              variant="destructive" 
              onClick={handleKillSwitch}
              className="flex-1 bg-red-600 hover:bg-red-700"
            >
              <Square className="w-4 h-4 mr-2" />
              Kill Switch - Pause All Trading
            </Button>
            <div className="text-sm text-gray-400 flex-1">
              Immediately pauses all active trading pairs and cancels pending orders.
              Use only in emergencies.
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Risk Configuration */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center space-x-2">
              <Settings className="w-5 h-5" />
              <span>Risk & Guardrails Configuration</span>
            </CardTitle>
            <div className="flex space-x-2">
              <Button variant="outline" onClick={handleExport} size="sm">
                <Download className="w-4 h-4 mr-2" />
                Export
              </Button>
              <Button variant="outline" onClick={handleReset} size="sm">
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset
              </Button>
              <Button 
                onClick={form.handleSubmit(onSubmit)} 
                disabled={!isDirty || saveMutation.isPending}
                size="sm"
              >
                <Save className="w-4 h-4 mr-2" />
                {saveMutation.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
              {/* Position Sizing */}
              <div>
                <h3 className="text-lg font-medium mb-4">Position Sizing</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="maxInventoryPctPerToken"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Max Inventory Per Token (%)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Maximum percentage of bankroll to hold in any single token
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="dailyLossCapPct"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Daily Loss Cap (%)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Maximum daily loss before automatic pause
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <Separator />

              {/* Profitability Guards */}
              <div>
                <h3 className="text-lg font-medium mb-4">Profitability Guards</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="minEdgeBps"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Minimum Edge (bps)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Minimum expected edge required to place orders
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="throughBps"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Through BPS</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Maximum slippage tolerance for market orders
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="atrMinPct"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>ATR Minimum (%)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            step="0.001"
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Minimum volatility required for trading
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <Separator />

              {/* Order Management */}
              <div>
                <h3 className="text-lg font-medium mb-4">Order Management</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="quoteTtlMs"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Quote TTL (ms)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Time-to-live for quotes before refresh
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="cancelAckMs"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cancel Acknowledgment Timeout (ms)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Timeout for order cancellation confirmation
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="midMoveBps"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Mid Move Threshold (bps)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Price move threshold to trigger order updates
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <Separator />

              {/* Loss Protection */}
              <div>
                <h3 className="text-lg font-medium mb-4">Loss Protection</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="nLosses"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Consecutive Losses Trigger</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Number of consecutive losses before cooldown
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="cooldownMin"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cooldown Duration (minutes)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Pause duration after loss trigger
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="rugKillPct"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Rug Pull Threshold (%)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Price drop % to trigger rug protection
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="rugWindowMin"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Rug Detection Window (minutes)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormDescription>
                          Time window for rug pull detection
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <Separator />

              {/* Advanced Options */}
              <div>
                <h3 className="text-lg font-medium mb-4">Advanced Options</h3>
                <FormField
                  control={form.control}
                  name="flattenOnCap"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border border-dark-700 p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">
                          Flatten on Daily Loss Cap
                        </FormLabel>
                        <FormDescription>
                          Automatically close all positions when daily loss cap is reached
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
