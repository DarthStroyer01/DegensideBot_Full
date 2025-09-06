import React from 'react';
import { Wallet as WalletIcon, RefreshCw, Plus, ExternalLink, Copy, Link as LinkIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/format';
import { config } from '@/config';
import { Chain } from '@/types';

interface WalletBalance {
  chain: Chain;
  address: string;
  balances: {
    symbol: string;
    amount: number;
    usdValue: number;
    icon: string;
  }[];
  totalUsd: number;
}

const mockWallets: WalletBalance[] = [
  {
    chain: 'SOL',
    address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    totalUsd: 8945.23,
    balances: [
      { symbol: 'SOL', amount: 34.567, usdValue: 6789.45, icon: '◎' },
      { symbol: 'BONK', amount: 12500000, usdValue: 356.78, icon: '🐶' },
      { symbol: 'WIF', amount: 543.21, usdValue: 1799.00, icon: '🎩' },
    ]
  },
  {
    chain: 'ETH',
    address: '0x742d35Cc6635C0532925a3b8D345D02E2c8A4F6c',
    totalUsd: 3902.09,
    balances: [
      { symbol: 'ETH', amount: 1.234, usdValue: 3245.67, icon: 'Ξ' },
      { symbol: 'PEPE', amount: 89000000, usdValue: 456.32, icon: '🐸' },
      { symbol: 'USDC', amount: 200.10, usdValue: 200.10, icon: '$' },
    ]
  },
  {
    chain: 'BSC',
    address: '0x8Ba1f109551bD432803012645Hac136c8D4e2b2c',
    totalUsd: 0,
    balances: []
  }
];

type PhantomProvider = {
  isPhantom?: boolean;
  publicKey?: { toString(): string };
  connect: (opts?: any) => Promise<{ publicKey: { toString(): string } }>;
  disconnect: () => Promise<void>;
};

function getPhantom(): PhantomProvider | null {
  if (typeof window !== 'undefined' && (window as any).solana && (window as any).solana.isPhantom) {
    return (window as any).solana as PhantomProvider;
  }
  return null;
}

async function fetchSolanaBalances(address: string): Promise<{ totalUsd: number; balances: { symbol: string; amount: number; usdValue: number; icon: string }[] }>
{
  // Minimal, read-only balance fetch: SOL balance via RPC, USDC via token accounts
  // You can swap to your RPC; using public endpoint for demo
  const endpoint = 'https://api.mainnet-beta.solana.com';
  const body = (method: string, params: any[]) => ({ jsonrpc: '2.0', id: 1, method, params });
  const headers = { 'content-type': 'application/json' };
  const post = async (b: any) => (await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(b) })).json();
  // 1) SOL balance
  const solRes = await post(body('getBalance', [address]));
  const lamports = Number(solRes?.result?.value || 0);
  const sol = lamports / 1_000_000_000;
  // 2) USDC token account balances (simplified: parseTokenAccountBalance by mint)
  const usdcMint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const getTokenAccs = await post(body('getTokenAccountsByOwner', [address, { mint: usdcMint }, { encoding: 'jsonParsed' } ]));
  const accs = (getTokenAccs?.result?.value || []) as any[];
  let usdc = 0;
  for (const acc of accs) {
    const ui = acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0;
    usdc += Number(ui);
  }
  // 3) Price approximations (very rough: USDC≈$1, SOL price from coingecko if needed; default static)
  const solPrice = 150; // fallback; replace with real price feed later
  const solUsd = sol * solPrice;
  const usdcUsd = usdc; // $1 peg
  const balances = [
    { symbol: 'SOL', amount: sol, usdValue: solUsd, icon: '◎' },
    { symbol: 'USDC', amount: usdc, usdValue: usdcUsd, icon: '$' },
  ];
  const totalUsd = solUsd + usdcUsd;
  return { totalUsd, balances };
}

export default function Wallet() {
  const [selectedChain, setSelectedChain] = React.useState<Chain>('SOL');
  const { toast } = useToast();
  const [phantomPk, setPhantomPk] = React.useState<string | null>(null);
  const [phantomBalances, setPhantomBalances] = React.useState<{ totalUsd: number; balances: any[] } | null>(null);
  const [venueBalances, setVenueBalances] = React.useState<{ totalUsd?: number; items?: any[] } | null>(null);

  const selectedWallet = mockWallets.find(w => w.chain === selectedChain);
  const totalPortfolioValue = (phantomBalances?.totalUsd || 0) + mockWallets.reduce((sum, wallet) => sum + wallet.totalUsd, 0);

  const handleCopyAddress = (address: string) => {
    navigator.clipboard.writeText(address);
    toast({
      title: "Address Copied",
      description: "Wallet address copied to clipboard",
    });
  };

  const handleSandboxFaucet = () => {
    toast({
      title: "Sandbox Funds Added",
      description: "Test tokens have been added to your wallet",
    });
  };

  const handleResetSandbox = () => {
    if (confirm('Are you sure you want to reset all sandbox wallets? This will clear all balances.')) {
      toast({
        title: "Sandbox Reset",
        description: "All sandbox wallets have been reset",
        variant: "destructive",
      });
    }
  };

  const handleConnectPhantom = async () => {
    const phantom = getPhantom();
    if (!phantom) {
      toast({ title: 'Phantom not found', description: 'Install Phantom extension and refresh.', variant: 'destructive' });
      return;
    }
    try {
      const res = await phantom.connect({ onlyIfTrusted: false });
      const addr = res.publicKey.toString();
      setPhantomPk(addr);
      toast({ title: 'Phantom connected', description: addr });
      const bal = await fetchSolanaBalances(addr);
      setPhantomBalances(bal);
    } catch (e: any) {
      toast({ title: 'Connect failed', description: e?.message || 'User rejected', variant: 'destructive' });
    }
  };

  const handleRefreshPhantom = async () => {
    if (!phantomPk) return;
    const bal = await fetchSolanaBalances(phantomPk);
    setPhantomBalances(bal);
  };

  const fetchVenueBalances = async () => {
    try {
      const res = await fetch(`${config.API_BASE_URL.replace(/\/$/, '')}/health`);
      const data = await res.json();
      const pf = data?.adapter?.portfolio;
      if (pf) setVenueBalances(pf);
    } catch {}
  };

  React.useEffect(() => {
    fetchVenueBalances();
  }, []);

  return (
    <div className="space-y-6">
      {/* Portfolio Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Total Portfolio</h3>
              <WalletIcon className="w-4 h-4 text-blue-500" />
            </div>
            <p className="text-2xl font-bold font-mono">{formatCurrency(totalPortfolioValue)}</p>
            <p className="text-sm text-green-500 mt-1">{phantomPk ? 'Connected: Phantom' : 'Sandbox Mode'}</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Active Trading</h3>
              <RefreshCw className="w-4 h-4 text-green-500" />
            </div>
            <p className="text-2xl font-bold font-mono">{(() => {
              const live = adminStatus?.isPaperTrading === false;
              if (live) return venueBalances?.totalUsd != null ? formatCurrency(venueBalances.totalUsd) : '—';
              return formatCurrency(venueBalances?.totalUsd || 0);
            })()}</p>
            <p className="text-sm text-gray-400 mt-1">Definitive portfolio</p>
          </CardContent>
        </Card>

        <Card className="border-dark-700 bg-dark-800">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm text-gray-400">Available</h3>
              <Plus className="w-4 h-4 text-yellow-500" />
            </div>
            <p className="text-2xl font-bold font-mono">{formatCurrency(totalPortfolioValue - 2847.91)}</p>
            <p className="text-sm text-gray-400 mt-1">Free to trade</p>
          </CardContent>
        </Card>
      </div>

      {/* Chain Selection / Connect Phantom */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Wallet Balances</CardTitle>
            <div className="flex items-center space-x-2">
              <Button variant="outline" size="sm" onClick={handleConnectPhantom}>
                <LinkIcon className="w-4 h-4 mr-2" />
                {phantomPk ? 'Reconnect Phantom' : 'Connect Phantom'}
              </Button>
              <Button variant="outline" size="sm" onClick={handleRefreshPhantom} disabled={!phantomPk}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh Balances
              </Button>
              <Select value={selectedChain} onValueChange={(value) => setSelectedChain(value as Chain)}>
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SOL">Solana</SelectItem>
                  <SelectItem value="ETH">Ethereum</SelectItem>
                  <SelectItem value="BSC">BSC</SelectItem>
                  <SelectItem value="BASE">Base</SelectItem>
                  <SelectItem value="ARBITRUM">Arbitrum</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm">
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {selectedChain === 'SOL' && phantomPk ? (
            <div className="space-y-4">
              {/* Wallet Address */}
              <div className="flex items-center justify-between p-3 bg-dark-700 rounded-xl">
                <div>
                  <p className="text-sm text-gray-400">Phantom Address</p>
                  <p className="font-mono text-sm">{phantomPk}</p>
                </div>
                <div className="flex space-x-2">
                  <Button variant="outline" size="sm" onClick={() => handleCopyAddress(phantomPk)}>
                    <Copy className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Token Balances */}
              <div className="space-y-3">
                {(phantomBalances?.balances || []).map((balance: any, idx: number) => (
                  <div key={idx} className="flex items-center justify-between p-4 bg-dark-700 rounded-xl">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center text-lg">
                        {balance.icon}
                      </div>
                      <div>
                        <p className="font-medium">{balance.symbol}</p>
                        <p className="text-sm text-gray-400">{balance.amount.toLocaleString()} tokens</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-medium">{formatCurrency(balance.usdValue)}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Total for SOL chain */}
              <div className="pt-4 border-t border-dark-600">
                <div className="flex justify-between items-center">
                  <span className="text-lg font-medium">Total (SOL)</span>
                  <span className="text-lg font-bold font-mono">{formatCurrency(phantomBalances?.totalUsd || 0)}</span>
                </div>
              </div>
            </div>
          ) : selectedWallet && (
            <div className="space-y-4">
              {/* Wallet Address */}
              <div className="flex items-center justify-between p-3 bg-dark-700 rounded-xl">
                <div>
                  <p className="text-sm text-gray-400">Wallet Address</p>
                  <p className="font-mono text-sm">{selectedWallet.address}</p>
                </div>
                <div className="flex space-x-2">
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={() => handleCopyAddress(selectedWallet.address)}
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                  <Button variant="outline" size="sm">
                    <ExternalLink className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Token Balances */}
              <div className="space-y-3">
                {selectedWallet.balances.length > 0 ? (
                  selectedWallet.balances.map((balance, index) => (
                    <div key={index} className="flex items-center justify-between p-4 bg-dark-700 rounded-xl">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center text-lg">
                          {balance.icon}
                        </div>
                        <div>
                          <p className="font-medium">{balance.symbol}</p>
                          <p className="text-sm text-gray-400">
                            {balance.amount.toLocaleString()} tokens
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-medium">{formatCurrency(balance.usdValue)}</p>
                        <p className="text-sm text-gray-400">
                          ${(balance.usdValue / balance.amount).toFixed(6)}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8 text-gray-400">
                    <WalletIcon className="w-12 h-12 mx-auto mb-4 opacity-50" />
                    <p>No tokens found on {selectedChain}</p>
                    <p className="text-sm mt-1">Use the faucet to add test tokens</p>
                  </div>
                )}
              </div>

              {/* Total for selected chain */}
              {selectedWallet.balances.length > 0 && (
                <div className="pt-4 border-t border-dark-600">
                  <div className="flex justify-between items-center">
                    <span className="text-lg font-medium">Total ({selectedChain})</span>
                    <span className="text-lg font-bold font-mono">
                      {formatCurrency(selectedWallet.totalUsd)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Sandbox Controls */}
      <Card className="border-yellow-500/20 bg-yellow-500/5">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2 text-yellow-500">
            <Plus className="w-5 h-5" />
            <span>Sandbox Controls</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-4">
            <Button 
              variant="outline" 
              onClick={handleSandboxFaucet}
              className="flex-1 border-yellow-500/50 text-yellow-500 hover:bg-yellow-500/10"
            >
              <Plus className="w-4 h-4 mr-2" />
              Add Test Tokens (Faucet)
            </Button>
            <Button 
              variant="outline" 
              onClick={handleResetSandbox}
              className="flex-1 border-red-500/50 text-red-500 hover:bg-red-500/10"
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Reset All Wallets
            </Button>
          </div>
          <p className="text-sm text-gray-400 mt-4">
            This is a sandbox environment. All tokens and balances are for testing purposes only.
            Real trading mode will connect to your actual wallets.
          </p>
        </CardContent>
      </Card>

      {/* Transaction History Placeholder */}
      <Card className="border-dark-700 bg-dark-800">
        <CardHeader>
          <CardTitle>Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-gray-400">
            <RefreshCw className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>Transaction history will appear here</p>
            <p className="text-sm mt-1">Connect to real networks to view transaction data</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
