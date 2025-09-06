import crypto from 'crypto';

// Your NEW API credentials
const API_KEY = 'dpka_47027de4_ebe5_47f9_9061_9abc628de643';
const API_SECRET = 'dpks_0d2cbf846616c0146dfd7ebadd3966770c3ece710628a5cc96c52fc1aa220520';

// Following the exact format from Definitive docs
function signAndSend(path, method, apiKey, apiSecret) {
  const timestamp = String(Date.now());
  
  // Create headers first
  const headers = {
    'x-definitive-api-key': apiKey,
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  
  // Create prehash string exactly as shown in docs
  const prehash = `${method} ${path}\nx-definitive-api-key:${apiKey}\nx-definitive-timestamp:${timestamp}\n`;
  
  // Sign the prehash
  const secret = apiSecret.startsWith('dpks_') ? apiSecret.slice(5) : apiSecret;
  const h = crypto.createHmac('sha256', Buffer.from(secret, 'utf8'));
  h.update(prehash, 'utf8');
  const signature = h.digest('hex');
  
  // Add signature to headers
  headers['x-definitive-signature'] = signature;
  
  return { headers, prehash, signature };
}

async function testDefinitiveExample() {
  try {
    const path = '/v2/portfolio';
    const method = 'GET';
    
    console.log('Testing with Definitive docs format...');
    console.log('API Key:', API_KEY);
    console.log('API Secret (first 10 chars):', API_SECRET.substring(0, 10) + '...');
    
    const { headers, prehash, signature } = signAndSend(path, method, API_KEY, API_SECRET);
    
    console.log('Prehash:', prehash);
    console.log('Signature:', signature);
    console.log('Headers:', JSON.stringify(headers, null, 2));
    
    const response = await fetch(`https://ddp.definitive.fi${path}`, {
      method,
      headers,
    });
    
    const text = await response.text();
    console.log('\nStatus:', response.status);
    console.log('Response:', text);
    
    if (response.ok) {
      console.log('\nSUCCESS! Following Definitive docs format works!');
      const data = JSON.parse(text);
      console.log('Portfolio:', data.portfolioName);
      console.log('Vaults:', data.vaults?.length || 0);
      console.log('\nVault details:');
      data.vaults?.forEach(vault => {
        console.log(`- ${vault.name} (${vault.chain.name}): ${vault.address} - Status: ${vault.status}`);
      });
    } else {
      console.log('\nFAILED! Even following Definitive docs format.');
      console.log('This suggests the API key itself has issues.');
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
}

testDefinitiveExample();
