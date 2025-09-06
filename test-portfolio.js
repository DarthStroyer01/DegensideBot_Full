import crypto from 'crypto';

// Your API credentials
const API_KEY = 'dpka_2569b957_e375_4bf8_9e16_8ee398408f9a';
const API_SECRET = 'dpks_1783a4fef60c22923f30901f0f1553c7620f228dd4cf2ca99985e744b33b6c28';

function sign(message, apiSecret) {
  // Strip dpks_ prefix before HMAC
  const secret = apiSecret?.startsWith('dpks_') ? apiSecret.slice(5) : apiSecret || '';
  const h = crypto.createHmac('sha256', Buffer.from(secret, 'utf8'));
  h.update(message, 'utf8');
  return h.digest('hex');
}

function defHeaders(method, path, body) {
  const timestamp = String(Date.now());
  const headers = {
    'x-definitive-api-key': API_KEY,
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  
  // Create prehash string
  const prehash = `${method} ${path}\nx-definitive-api-key:${API_KEY}\nx-definitive-timestamp:${timestamp}\n${body || ''}`;
  const signature = sign(prehash, API_SECRET);
  
  return {
    ...headers,
    'x-definitive-signature': signature,
  };
}

async function checkPortfolio() {
  try {
    const method = 'GET';
    const path = '/v2/portfolio';
    const headers = defHeaders(method, path, '');
    
    console.log('Making request to:', `https://ddp.definitive.fi${path}`);
    console.log('Headers:', JSON.stringify(headers, null, 2));
    
    const response = await fetch(`https://ddp.definitive.fi${path}`, {
      method,
      headers,
    });
    
    const text = await response.text();
    console.log('Status:', response.status);
    console.log('Response:', text);
    
    if (response.ok) {
      const data = JSON.parse(text);
      console.log('\nPortfolio Details:');
      console.log('Portfolio ID:', data.portfolioId);
      console.log('Portfolio Name:', data.portfolioName);
      console.log('Organization ID:', data.organizationId);
      console.log('Created:', data.createdAt);
      console.log('\nVaults:');
      data.vaults.forEach(vault => {
        console.log(`- ${vault.name} (${vault.chain.name}): ${vault.address} - Status: ${vault.status}`);
      });
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
}

checkPortfolio();
