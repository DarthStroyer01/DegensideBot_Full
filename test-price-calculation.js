// Test script to verify price calculations
// Run with: node test-price-calculation.js

function calculatePriceFromQuote(quote, params) {
  try {
    const side = params.orderSide;
    const amountOut = Number(quote?.quotedAmountOut || quote?.amountOut || 0);
    const qty = Number(params.qty || 0);
    
    console.log(`Inputs: side=${side}, amountOut=${amountOut}, qty=${qty}`);
    
    if (!(amountOut > 0) || !(qty > 0)) {
      console.log(`❌ Invalid amounts: amountOut=${amountOut}, qty=${qty}`);
      return null;
    }
    
    if (!isFinite(amountOut) || !isFinite(qty)) {
      console.log(`❌ Non-finite amounts: amountOut=${amountOut}, qty=${qty}`);
      return null;
    }
    
    let price;
    
    if (side === 'sell') {
      // Selling contraAsset to receive targetAsset
      price = amountOut / qty;
      console.log(`📊 SELL: price = ${amountOut} (target) / ${qty} (contra) = ${price}`);
    } else if (side === 'buy') {
      // Buying contraAsset using targetAsset
      price = qty / amountOut;
      console.log(`📊 BUY: price = ${qty} (target) / ${amountOut} (contra) = ${price}`);
    } else {
      console.log(`❌ Unknown orderSide: ${side}`);
      return null;
    }
    
    if (!isFinite(price) || price <= 0) {
      console.log(`❌ Invalid calculated price: ${price}`);
      return null;
    }
    
    console.log(`✅ Final price: $${price.toFixed(6)}`);
    return price;
  } catch (error) {
    console.log(`❌ Error calculating price:`, error);
    return null;
  }
}

// Test cases based on your logs
console.log('=== Testing Price Calculations ===\n');

// Test 1: JitoSOL (should be ~$236)
console.log('Test 1: JitoSOL/USDC (SELL)');
const test1 = {
  quote: { quotedAmountOut: "4.7370683687" },
  params: {
    orderSide: "sell",
    qty: "0.02",
    targetAsset: "USDC",
    contraAsset: "JitoSOL"
  }
};
calculatePriceFromQuote(test1.quote, test1.params);
console.log('Expected: ~$236.85\n');

// Test 2: BOME (should be ~$0.002)
console.log('Test 2: BOME/USDC (SELL)');
const test2 = {
  quote: { quotedAmountOut: "0.0000438762" },
  params: {
    orderSide: "sell",
    qty: "0.02",
    targetAsset: "USDC",
    contraAsset: "BOME"
  }
};
calculatePriceFromQuote(test2.quote, test2.params);
console.log('Expected: ~$0.002194\n');

// Test 3: SOL (should be ~$100-200)
console.log('Test 3: SOL/USDC (SELL)');
const test3 = {
  quote: { quotedAmountOut: "2.5" },
  params: {
    orderSide: "sell",
    qty: "0.02",
    targetAsset: "USDC",
    contraAsset: "SOL"
  }
};
calculatePriceFromQuote(test3.quote, test3.params);
console.log('Expected: ~$125\n');

// Test 4: Invalid data
console.log('Test 4: Invalid data');
const test4 = {
  quote: { quotedAmountOut: "0" },
  params: {
    orderSide: "sell",
    qty: "0.02",
    targetAsset: "USDC",
    contraAsset: "INVALID"
  }
};
calculatePriceFromQuote(test4.quote, test4.params);
console.log('Expected: null\n');

console.log('=== Test Complete ===');
