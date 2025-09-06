// Simple test script for Definitive API
// Run with: npx tsx test-simple.js

import { getPortfolioBalances } from './server/trading/adapters/definitive/trading.js';

async function testDefinitiveAPI() {
  console.log('Testing Definitive API...\n');
  
  try {
    // Test portfolio balances
    console.log('1. Fetching portfolio balances...');
    const portfolio = await getPortfolioBalances();
    
    if (portfolio) {
      console.log('   SUCCESS: Portfolio data received');
      console.log('   Total USD: $' + (portfolio.totalUsd?.toFixed(2) || 'N/A'));
      console.log('   Total Items: ' + (portfolio.items?.length || 0));
      
      if (portfolio.items && portfolio.items.length > 0) {
        console.log('   Individual Positions:');
        portfolio.items.forEach((item, index) => {
          if (item.amount > 0) {
            const value = item.usdValue || 0;
            const price = item.amount > 0 ? value / item.amount : 0;
            console.log('      ' + (index + 1) + '. ' + item.symbol + ': ' + item.amount.toFixed(6) + ' @ $' + price.toFixed(6) + ' = $' + value.toFixed(2));
          }
        });
      } else {
        console.log('   No positions found');
      }
    } else {
      console.log('   ERROR: No portfolio data received');
    }
    
    console.log('');
    console.log('Definitive API test completed!');
    
  } catch (error) {
    console.error('API test failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

testDefinitiveAPI().catch(console.error);
