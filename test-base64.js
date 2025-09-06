import crypto from 'crypto';

// Your NEW API credentials
const API_KEY = 'dpka_47027de4_ebe5_47f9_9061_9abc628de643';
const API_SECRET = 'dpks_0d2cbf846616c0146dfd7ebadd3966770c3ece710628a5cc96c52fc1aa220520';

function signWithBase64(message, apiSecret) {
  // Remove dpks_ prefix and try base64 decoding
  const secretWithoutPrefix = apiSecret.startsWith('dpks_') ? apiSecret.slice(5) : apiSecret;
  
  try {
    // Try base64 decoding
    const decodedSecret = Buffer.from(secretWithoutPrefix, 'base64');
    console.log('Base64 decoding successful, using decoded bytes');
    const h = crypto.createHmac('sha256', decodedSecret);
    h.update(message, 'utf8');
    return h.digest('hex');
  } catch (error) {
    // Fall back to raw string
    console.log('Base64 decoding failed, using raw string');
    const h = crypto.createHmac('sha256', Buffer.from(secretWithoutPrefix, 'utf8'));
    h.update(message, 'utf8');
    return h.digest('hex');
  }
}

async function testBase64Decoding() {
  try {
    const method = 'GET';
    const path = '/v2/portfolio';
    const timestamp = String(Date.now());
    
    // Create prehash
    const prehash = `${method} ${path}\nx-definitive-api-key:${API_KEY}\nx-definitive-timestamp:${timestamp}\n`;
    
    // Sign with base64 decoding
    const signature = signWithBase64(prehash, API_SECRET);
    
    const headers = {
      'x-definitive-api-key': API_KEY,
      'x-definitive-timestamp': timestamp,
      'x-definitive-signature': signature,
      'content-type': 'application/json',
    };
    
    console.log('Testing with base64-decoded secret...');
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
      console.log('\nSUCCESS! Base64 decoding worked!');
      const data = JSON.parse(text);
      console.log('Portfolio:', data.portfolioName);
    } else {
      console.log('\nFAILED! Base64 decoding didn\'t work.');
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
}

testBase64Decoding();
