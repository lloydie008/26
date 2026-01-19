/**
 * PHCorner Netflix Extension - Session Monitor (Secure RPC Version)
 * Modified for persistence: Only log out if voucher is expired, disabled, or deleted.
 */

const MONITOR_CONFIG = {
  enabled: true,
  checkInterval: 60 * 1000, // 1 minute
  enableLogging: false,
  initialCheckDelay: 5 * 1000
};

let monitorInterval = null;
let isMonitoring = false;

function log(...args) {
  if (MONITOR_CONFIG.enableLogging) {
    console.log('[Session Monitor]', ...args);
  }
}

/**
 * Check if user code is still valid using secure RPC
 */
async function checkUserCodeStatus(userCode) {
  try {
    // Call secure RPC
    const result = await self.supabaseRpc('check_voucher_status', {
      p_voucher_code: userCode
    });

    if (!result) {
      log('RPC failed, failing open to maintain persistence during network issues');
      return true;
    }

    // ONLY logout if explicitly invalid (expired, disabled, or not found)
    if (result.valid === false) {
      log('Voucher invalid:', result.reason);
      return false;
    }

    return true;
  } catch (error) {
    log('Error checking status, failing open:', error);
    return true; // Fail open to prevent accidental logouts
  }
}

/**
 * Main session verification
 */
async function verifySessionStillValid() {
  try {
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(['userCode'], resolve);
    });

    if (!result.userCode) {
      log('No userCode found, stopping monitor');
      return false;
    }

    const isValid = await checkUserCodeStatus(result.userCode);
    if (!isValid) {
      log('Session invalidated by server');
      await performSilentLogout();
      return false;
    }

    return true;
  } catch (error) {
    return true;
  }
}

async function performSilentLogout() {
  try {
    log('Performing silent logout due to voucher invalidation');
    
    // Preserve secure_device_data so the device doesn't count as "new" later
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get(['secure_device_data'], resolve);
    });

    await new Promise((resolve) => {
      chrome.storage.local.clear(() => {
        if (stored.secure_device_data) {
          chrome.storage.local.set({ secure_device_data: stored.secure_device_data }, resolve);
        } else {
          resolve();
        }
      });
    });

    // Notify background script to clear its internal state
    chrome.runtime.sendMessage({ action: 'logout' });
    
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: 'PHCorner Netflix',
      message: 'Your session has expired or been disabled.',
      priority: 2
    });
  } catch (error) {
    console.error('Logout error:', error);
  }
}

function startMonitoring() {
  if (isMonitoring) return;
  isMonitoring = true;
  log('Monitoring started');

  // Initial check
  setTimeout(async () => {
    const isValid = await verifySessionStillValid();
    if (!isValid) stopMonitoring();
  }, MONITOR_CONFIG.initialCheckDelay);

  // Periodic check
  monitorInterval = setInterval(async () => {
    const isValid = await verifySessionStillValid();
    if (!isValid) stopMonitoring();
  }, MONITOR_CONFIG.checkInterval);
}

function stopMonitoring() {
  if (monitorInterval) clearInterval(monitorInterval);
  isMonitoring = false;
  log('Monitoring stopped');
}

// Message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'startSessionMonitoring') {
    startMonitoring();
    sendResponse({ success: true });
  } else if (message.action === 'stopSessionMonitoring') {
    stopMonitoring();
    sendResponse({ success: true });
  } else if (message.action === 'forceSessionCheck') {
    verifySessionStillValid().then(isValid => {
      sendResponse({ success: true, isValid });
    });
    return true;
  }
});

// Auto-start monitoring if a userCode exists on startup
chrome.storage.local.get(['userCode'], (result) => {
  if (result.userCode) {
    log('User code found on startup, resuming monitoring');
    startMonitoring();
  }
});
