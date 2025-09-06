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

// Try different prehash formats
function defHeadersV1(method, path, body) {
  const timestamp = String(Date.now());
  const headers = {
    'x-definitive-api-key': API_KEY,
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  
  // Format 1: method + path + timestamp + headers + body
  const prehash = `${method} ${path}\nx-definitive-api-key:${API_KEY}\nx-definitive-timestamp:${timestamp}\n${body || ''}`;
  const signature = sign(prehash, API_SECRET);
  
  return {
    ...headers,
    'x-definitive-signature': signature,
  };
}

function defHeadersV2(method, path, body) {
  const timestamp = String(Date.now());
  const headers = {
    'x-definitive-api-key': API_KEY,
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  
  // Format 2: just method + path + timestamp
  const prehash = `${method} ${path} ${timestamp}`;
  const signature = sign(prehash, API_SECRET);
  
  return {
    ...headers,
    'x-definitive-signature': signature,
  };
}

function defHeadersV3(method, path, body) {
  const timestamp = String(Date.now());
  const headers = {
    'x-definitive-api-key': API_KEY,
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  
  // Format 3: method + path + headers sorted + body
  const headerPart = `x-definitive-api-key:${API_KEY}\nx-definitive-timestamp:${timestamp}`;
  const prehash = `${method} ${path}\n${headerPart}\n${body || ''}`;
  const signature = sign(prehash, API_SECRET);
  
  return {
    ...headers,
    'x-definitive-signature': signature,
  };
}

async function testFormat(version, headers) {
  try {
    const method = 'GET';
    const path = '/v2/portfolio';
    
    console.log(`\n=== Testing Format ${version} ===`);
    console.log('Headers:', JSON.stringify(headers, null, 2));
    
    const response = await fetch(`https://ddp.definitive.fi${path}`, {
      method,
      headers,
    });
    
    const text = await response.text();
    console.log('Status:', response.status);
    console.log('Response:', text);
    
    if (response.ok) {
      console.log('SUCCESS! Format', version, 'works!');
      return true;
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
  return false;
}

async function testAllFormats() {
  const method = 'GET';
  const path = '/v2/portfolio';
  
  console.log('Testing different signature formats...');
  
  const headers1 = defHeadersV1(method, path, '');
  const headers2 = defHeadersV2(method, path, '');
  const headers3 = defHeadersV3(method, path, '');
  
  await testFormat(1, headers1);
  await testFormat(2, headers2);
  await testFormat(3, headers3);
}

testAllFormats();
