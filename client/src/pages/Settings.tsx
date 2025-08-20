import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Settings as SettingsIcon, Save, RotateCcw, Moon, Sun, Globe, Database } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useSettingsStore } from '@/store/settings';

const settingsSchema = z.object({
  apiBaseUrl: z.string().url('Must be a valid URL'),
  wsUrl: z.string().min(1, 'WebSocket URL is required'),
  dataSource: z.enum(['MOCK', 'REAL']),
  dexscreenerBase: z.string().url('Must be a valid URL'),
  theme: z.enum(['light', 'dark']),
  timezone: z.string(),
  precision: z.number().min(2).max(8),
  persistSettings: z.boolean(),
});

export default function Settings() {
  const { settings, updateSettings, resetSettings } = useSettingsStore();
  const { toast } = useToast();

  const form = useForm({
    resolver: zodResolver(settingsSchema),
    defaultValues: settings,
    values: settings,
  });

  const onSubmit = (data: z.infer<typeof settingsSchema>) => {
    updateSettings(data);
    
    // Apply theme immediately
    document.documentElement.classList.toggle('dark', data.theme === 'dark');
    
    toast({
      title: "Settings Saved",
      description: "Your preferences have been updated successfully.",
    });
  };

  const handleReset = () => {
    if (confirm('Are you sure you want to reset all settings to defaults?')) {
      resetSettings();
      form.reset();
      toast({
        title: "Settings Reset",
        description: "All settings have been reset to defaults.",
      });
    }
  };

  const isDirty = form.formState.isDirty;

  return (
    <div className="space-y-6">
      {/* API Configuration */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Database className="w-5 h-5" />
            <span>Backend Configuration</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="apiBaseUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>API Base URL</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="http://localhost:5000/api" />
                      </FormControl>
                      <FormDescription>
                        Base URL for REST API endpoints
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="wsUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>WebSocket URL</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="ws://localhost:5000/ws" />
                      </FormControl>
                      <FormDescription>
                        WebSocket endpoint for real-time updates
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="dataSource"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data Source</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="MOCK">Mock (Development)</SelectItem>
                          <SelectItem value="REAL">Real (Production)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Switch between mock data and real API
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="dexscreenerBase"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Dexscreener API URL</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="https://api.dexscreener.com" />
                      </FormControl>
                      <FormDescription>
                        Base URL for Dexscreener API
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {settings.dataSource === 'MOCK' && (
                <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
                  <div className="flex items-center space-x-2">
                    <SettingsIcon className="w-4 h-4 text-yellow-500" />
                    <span className="text-sm text-yellow-500 font-medium">
                      Development Mode Active
                    </span>
                  </div>
                  <p className="text-sm text-yellow-600 mt-1">
                    Using mock data for development. Switch to REAL for production trading.
                  </p>
                </div>
              )}
            </form>
          </Form>
        </CardContent>
      </Card>

      <Separator />

      {/* UI Preferences */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <SettingsIcon className="w-5 h-5" />
            <span>User Interface</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <div className="space-y-6">
              <FormField
                control={form.control}
                name="theme"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border border-dark-700 p-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Theme</FormLabel>
                      <FormDescription>
                        Choose between light and dark mode
                      </FormDescription>
                    </div>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-32">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="light">
                          <div className="flex items-center space-x-2">
                            <Sun className="w-4 h-4" />
                            <span>Light</span>
                          </div>
                        </SelectItem>
                        <SelectItem value="dark">
                          <div className="flex items-center space-x-2">
                            <Moon className="w-4 h-4" />
                            <span>Dark</span>
                          </div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="timezone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Timezone</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="UTC">UTC</SelectItem>
                          <SelectItem value="America/New_York">Eastern Time</SelectItem>
                          <SelectItem value="America/Chicago">Central Time</SelectItem>
                          <SelectItem value="America/Denver">Mountain Time</SelectItem>
                          <SelectItem value="America/Los_Angeles">Pacific Time</SelectItem>
                          <SelectItem value="Europe/London">London</SelectItem>
                          <SelectItem value="Europe/Berlin">Berlin</SelectItem>
                          <SelectItem value="Asia/Tokyo">Tokyo</SelectItem>
                          <SelectItem value="Asia/Shanghai">Shanghai</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Display timezone for timestamps
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="precision"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Price Precision</FormLabel>
                      <Select 
                        onValueChange={(value) => field.onChange(parseInt(value))} 
                        defaultValue={field.value.toString()}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="2">2 decimals</SelectItem>
                          <SelectItem value="3">3 decimals</SelectItem>
                          <SelectItem value="4">4 decimals</SelectItem>
                          <SelectItem value="6">6 decimals</SelectItem>
                          <SelectItem value="8">8 decimals</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Number of decimal places for price display
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="persistSettings"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border border-dark-700 p-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">
                        Persist Settings
                      </FormLabel>
                      <FormDescription>
                        Save settings to browser storage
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
          </Form>
        </CardContent>
      </Card>

      {/* Action Buttons */}
      <Card className="border-dark-700 bg-dark-800">
        <CardContent className="p-6">
          <div className="flex justify-between items-center">
            <div className="text-sm text-gray-400">
              {isDirty ? 'You have unsaved changes' : 'All changes saved'}
            </div>
            <div className="flex space-x-3">
              <Button 
                variant="outline" 
                onClick={handleReset}
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset to Defaults
              </Button>
              <Button 
                onClick={form.handleSubmit(onSubmit)}
                disabled={!isDirty}
              >
                <Save className="w-4 h-4 mr-2" />
                Save Changes
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* System Information */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Globe className="w-5 h-5" />
            <span>System Information</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-400">Version:</span>
                <span className="font-mono">1.0.0</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Build:</span>
                <span className="font-mono">dev-{new Date().toISOString().split('T')[0]}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Environment:</span>
                <span className="font-mono">{settings.dataSource.toLowerCase()}</span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-400">Local Storage:</span>
                <span className={settings.persistSettings ? 'text-green-500' : 'text-red-500'}>
                  {settings.persistSettings ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">WebSocket:</span>
                <span className="text-green-500">Connected</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">API Status:</span>
                <span className="text-green-500">Healthy</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
