/**
 * PHCorner Extension - Centralized Supabase API Module
 * This module centralizes all Supabase interactions using secure RPC calls.
 */

const SUPABASE_URL = 'https://lrxhstnuddbzitdwkksg.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_w7R2Rh797V8S0II-hlks_A_bN9a7gsk';

/**
 * Make a secure RPC call to Supabase
 * @param {string} functionName - The name of the Postgres function to call
 * @param {object} params - Parameters to pass to the function
 * @returns {Promise<any>} Response data or null on error
 */
async function supabaseRpc(functionName, params = {}) {
  try {
    const url = `${SUPABASE_URL}/rest/v1/rpc/${functionName}`;
    const headers = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json'
    };

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Supabase API] RPC ${functionName} failed:`, response.status, errorText);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`[Supabase API] RPC ${functionName} error:`, error);
    return null;
  }
}

// Export to window for use in other scripts
if (typeof window !== 'undefined') {
  window.SUPABASE_URL = SUPABASE_URL;
  window.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  window.supabaseRpc = supabaseRpc;
}

// Also support service worker context
if (typeof self !== 'undefined') {
  self.SUPABASE_URL = SUPABASE_URL;
  self.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  self.supabaseRpc = supabaseRpc;
}
