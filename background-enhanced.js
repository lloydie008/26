/**
 * PHCorner Netflix Extension - Enhanced Background Script
 * Modified for persistence: Ensures session state is restored on startup.
 */

console.log('[Background Enhanced] Loading enhanced background script');

const BACKGROUND_ENHANCEMENT_CONFIG = {
  enableSessionMonitoring: true,
  enableAutoSync: true,
  enableLogging: false
};

function log(...args) {
  if (BACKGROUND_ENHANCEMENT_CONFIG.enableLogging) {
    console.log('[Background Enhanced]', ...args);
  }
}

/**
 * Sync session data periodically
 */
async function syncSessionData() {
  try {
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(['deviceId', 'subscriptionKey', 'userCode'], resolve);
    });

    if (!result.userCode) return;

    // Trigger a session check via message to session monitor
    chrome.runtime.sendMessage({ action: 'forceSessionCheck' }, (response) => {
      if (response && response.success) {
        log('Session sync completed, valid:', response.isValid);
      }
    });
  } catch (error) {
    log('Error syncing session data:', error);
  }
}

/**
 * Enhanced Message Handlers
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  try {
    if (message.action === 'enhancedActivationComplete') {
      if (BACKGROUND_ENHANCEMENT_CONFIG.enableSessionMonitoring) {
        chrome.runtime.sendMessage({ action: 'startSessionMonitoring' });
      }
      sendResponse({ success: true });
      return true;
    }

    if (message.action === 'syncSession') {
      syncSessionData().then(() => {
        sendResponse({ success: true });
      });
      return true;
    }
  } catch (error) {
    log('Error in enhanced message handler:', error);
  }
});

/**
 * Initialization: Restore session state on startup
 */
async function initializeEnhancedBackground() {
  try {
    log('Initializing enhanced background functionality');

    // 1. Check for existing session
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(['subscriptionKey', 'userCode'], resolve);
    });

    if (result.subscriptionKey && result.userCode) {
      log('Existing session found, ensuring background.min.js is aware');
      
      // We re-send the verifyKey message to the background script on startup
      // to ensure its internal state is populated without user interaction.
      setTimeout(() => {
        chrome.runtime.sendMessage({ 
          action: 'verifyKey', 
          key: result.subscriptionKey 
        }, (response) => {
          log('Re-authenticated session on startup:', response?.success);
        });
      }, 2000); // Small delay to ensure background.min.js is ready
    }

    // 2. Set up periodic sync
    setInterval(syncSessionData, 10 * 60 * 1000);

    // 3. Set up Chrome alarms for reliable periodic checks
    chrome.alarms.create('sessionCheck', { periodInMinutes: 5 });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === 'sessionCheck') syncSessionData();
    });

    log('Enhanced background functionality initialized');
  } catch (error) {
    log('Error initializing enhanced background:', error);
  }
}

// Initialize when script loads
initializeEnhancedBackground();
