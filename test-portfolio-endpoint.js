import crypto from 'crypto';

// Your NEW API credentials
const API_KEY = 'dpka_47027de4_ebe5_47f9_9061_9abc628de643';
const API_SECRET = 'dpks_0d2cbf846616c0146dfd7ebadd3966770c3ece710628a5cc96c52fc1aa220520';

function sign(message, apiSecret) {
  const secret = apiSecret.startsWith('dpks_') ? apiSecret.slice(5) : apiSecret;
  const h = crypto.createHmac('sha256', Buffer.from(secret, 'utf8'));
  h.update(message, 'utf8');
  return h.digest('hex');
}

async function testPortfolioEndpoint() {
  try {
    // Test 1: Try portfolio-scoped quote endpoint (what we actually need)
    const method = 'POST';
    const path = '/v2/portfolio/trade/quote';
    const timestamp = String(Date.now());
    
    const body = {
      type: 'market',
      chain: 'solana',
      targetAsset: 'So11111111111111111111111111111111111111112',
      contraAsset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      qty: '0.01',
      orderSide: 'sell',
      slippageTolerance: '0.0100',
      maxPriceImpact: '0.0100'
    };
    
    const bodyString = JSON.stringify(body);
    const prehash = `${method} ${path}\nx-definitive-api-key:${API_KEY}\nx-definitive-timestamp:${timestamp}\n${bodyString}`;
    const signature = sign(prehash, API_SECRET);
    
    const headers = {
      'x-definitive-api-key': API_KEY,
      'x-definitive-timestamp': timestamp,
      'x-definitive-signature': signature,
      'content-type': 'application/json',
    };
    
    console.log('Testing portfolio-scoped quote endpoint...');
    console.log('Path:', path);
    console.log('Body:', bodyString);
    console.log('Prehash:', prehash);
    console.log('Signature:', signature);
    
    const response = await fetch(`https://ddp.definitive.fi${path}`, {
      method,
      headers,
      body: bodyString,
    });
    
    const text = await response.text();
    console.log('\nStatus:', response.status);
    console.log('Response:', text);
    
    if (response.ok) {
      console.log('\nSUCCESS! Portfolio endpoint works!');
      const data = JSON.parse(text);
      console.log('Quote received:', data);
    } else {
      console.log('\nFAILED! Portfolio endpoint also failed.');
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
}

testPortfolioEndpoint();
