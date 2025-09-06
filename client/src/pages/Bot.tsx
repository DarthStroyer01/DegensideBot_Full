import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Settings, AlertTriangle, Save, RotateCcw, Download, Square, Play, Pause } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  const [modePending, setModePending] = React.useState(false);
  const [paperPending, setPaperPending] = React.useState(false);
  const [sweep, setSweep] = React.useState<{venueFloorUsd: number; venueCeilUsd: number; profitSweepPct: number; walletMinSol: number; enabled: boolean} | null>(null);

  // Admin status
  const [adminStatus, setAdminStatus] = React.useState<{isPaperTrading: boolean; paused: boolean; bankrollUsd: number; pairCount: number; botMode?: 'DEGEN'|'PRUDENT'} | null>(null);
  React.useEffect(() => {
    fetch('/api/admin/status')
      .then(r => r.json())
      .then(setAdminStatus)
      .catch(() => {});
    fetch('/api/admin/sweep-policy').then(r => r.json()).then(setSweep).catch(() => {});
  }, []);

  const togglePaper = () => {
    setPaperPending(true);
    fetch('/api/admin/toggle-paper', { method: 'POST' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('Failed to toggle')))
      .then((j) => {
        toast({ title: 'Trading Mode Updated', description: j?.message || (j?.isPaperTrading ? 'Switched to PAPER (paused until resume)' : 'Switched to LIVE (paused until resume)') });
        return fetch('/api/admin/status').then(r => r.json()).then(setAdminStatus);
      })
      .catch((e) => toast({ title: 'Toggle Failed', description: e.message, variant: 'destructive' }))
      .finally(() => setPaperPending(false));
  };

  const pauseAll = () => {
    fetch('/api/admin/pause-all', { method: 'POST' })
      .then(() => fetch('/api/admin/status').then(r => r.json()).then(setAdminStatus));
  };

  const resumeAll = () => {
    fetch('/api/admin/resume-all', { method: 'POST' })
      .then(() => fetch('/api/admin/status').then(r => r.json()).then(setAdminStatus));
  };

  const setMode = (mode: 'DEGEN'|'PRUDENT') => {
    setModePending(true);
    fetch(`/api/admin/set-mode?mode=${mode}`, { method: 'POST' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('Failed to set mode')))
      .then(() => fetch('/api/admin/status').then(r => r.json()).then(setAdminStatus))
      .then(() => {
        toast({ title: 'Mode updated', description: `Switched to ${mode} mode.` });
      })
      .catch((e) => {
        toast({ title: 'Failed to update mode', description: e.message, variant: 'destructive' });
      })
      .finally(() => setModePending(false));
  };

  const saveSweep = async () => {
    if (!sweep) return;
    await fetch('/api/admin/sweep-policy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sweep) });
    toast({ title: 'Sweep policy saved' });
  };

  const previewSweep = async () => {
    const r = await fetch('/api/admin/sweep-preview');
    const j = await r.json();
    toast({ title: 'Sweep preview', description: `Venue=${j.totalUsd?.toFixed?.(2)} over=${j.over?.toFixed?.(2)} under=${j.under?.toFixed?.(2)}` });
  };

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
            <Button variant="outline" onClick={pauseAll} className="flex-1">
              <Pause className="w-4 h-4 mr-2" />
              Pause All
            </Button>
            <Button variant="default" onClick={resumeAll} className="flex-1">
              <Play className="w-4 h-4 mr-2" />
              Resume All
            </Button>
            <div className="text-sm text-gray-400 flex-1">
              Immediately pauses all active trading pairs and cancels pending orders.
              Use only in emergencies.
            </div>
          </div>
          <div className="mt-3 text-sm text-gray-400 grid grid-cols-2 gap-2">
            <div>Mode: <span className="font-mono">{adminStatus?.isPaperTrading ? 'PAPER' : 'LIVE'}</span></div>
            <div>Paused: <span className="font-mono">{adminStatus?.paused ? 'YES' : 'NO'}</span></div>
            <div>Bankroll: <span className="font-mono">${adminStatus?.bankrollUsd != null ? Number(adminStatus.bankrollUsd).toFixed(2) : '—'}</span></div>
            <div>Active Pairs: <span className="font-mono">{adminStatus?.pairCount ?? '—'}</span></div>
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
              <div className="flex items-center space-x-2">
                <span className="text-sm text-gray-400">Bot Mode</span>
                <Select value={adminStatus?.botMode || 'PRUDENT'} onValueChange={(v) => setMode(v as any)} disabled={modePending}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue placeholder={modePending ? 'Updating…' : 'Select mode'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DEGEN">DEGEN</SelectItem>
                    <SelectItem value="PRUDENT">PRUDENT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={togglePaper} size="sm" disabled={paperPending}>
                {paperPending ? 'Updating…' : adminStatus?.isPaperTrading ? (<>
                  <Play className="w-4 h-4 mr-2" /> Go Live
                </>) : (<>
                  <Pause className="w-4 h-4 mr-2" /> Paper Mode
                </>)}
              </Button>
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
          {/* Venue Sweep Policy */}
          <div className="mb-8">
            <h3 className="text-lg font-medium mb-4">Venue Sweep Policy</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm text-gray-400">Venue Floor (USD)</label>
                <Input type="number" value={sweep?.venueFloorUsd ?? 0} onChange={e => setSweep(prev => ({ ...(prev||{} as any), venueFloorUsd: Number(e.target.value||0) }))} />
              </div>
              <div>
                <label className="text-sm text-gray-400">Venue Ceiling (USD)</label>
                <Input type="number" value={sweep?.venueCeilUsd ?? 0} onChange={e => setSweep(prev => ({ ...(prev||{} as any), venueCeilUsd: Number(e.target.value||0) }))} />
              </div>
              <div>
                <label className="text-sm text-gray-400">Profit Sweep (%)</label>
                <Input type="number" value={sweep?.profitSweepPct ?? 0} onChange={e => setSweep(prev => ({ ...(prev||{} as any), profitSweepPct: Number(e.target.value||0) }))} />
              </div>
              <div>
                <label className="text-sm text-gray-400">Wallet Min SOL</label>
                <Input type="number" value={sweep?.walletMinSol ?? 0} onChange={e => setSweep(prev => ({ ...(prev||{} as any), walletMinSol: Number(e.target.value||0) }))} />
              </div>
            </div>
            <div className="mt-3 flex items-center space-x-2">
              <Switch checked={sweep?.enabled ?? false} onCheckedChange={v => setSweep(prev => ({ ...(prev||{} as any), enabled: v }))} />
              <span className="text-sm">Enable policy</span>
              <Button size="sm" variant="outline" onClick={saveSweep}>Save Policy</Button>
              <Button size="sm" variant="outline" onClick={previewSweep}>Preview</Button>
            </div>
          </div>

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
