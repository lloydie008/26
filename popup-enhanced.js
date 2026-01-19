/**
 * PHCorner Extension - Enhanced Popup (Secure RPC Version)
 * This version uses the centralized activate_voucher RPC.
 */

(function() {
  'use strict';

  console.log('[Enhanced Popup] Initializing secure RPC layer');

  function log(...args) {
    console.log('[Enhanced Popup]', ...args);
  }

  async function interceptActivationButton() {
    const verifyBtn = document.getElementById('verifyKeyBtn');
    const subscriptionKeyInput = document.getElementById('subscriptionKey');
    
    if (!verifyBtn || !subscriptionKeyInput) {
      setTimeout(interceptActivationButton, 500);
      return;
    }

    // Clone button to remove existing listeners
    const newButton = verifyBtn.cloneNode(true);
    verifyBtn.parentNode.replaceChild(newButton, verifyBtn);

    newButton.addEventListener('click', async function(e) {
      e.preventDefault();
      const voucherCode = subscriptionKeyInput.value.trim();
      if (!voucherCode) {
        showStatus('Please enter a voucher code', 'error');
        return;
      }

      newButton.disabled = true;
      newButton.textContent = 'Validating...';

      try {
        // Use the refactored validation module which calls activate_voucher RPC
        const result = await window.validateVoucherWithDeviceCheck(voucherCode);

        if (result.success) {
          // Store credentials for the background script
          await new Promise((resolve) => {
            chrome.storage.local.set({
              subscriptionKey: result.activationKey,
              deviceId: result.deviceId,
              userCode: voucherCode,
              [`expiry_${voucherCode}`]: result.expiresAt ? new Date(result.expiresAt).getTime() : null
            }, resolve);
          });

          newButton.textContent = 'Activating...';
          
          // Notify background script
          chrome.runtime.sendMessage(
            { action: 'verifyKey', key: result.activationKey },
            (response) => {
              newButton.disabled = false;
              newButton.textContent = 'Activate';

              if (response && response.success) {
                document.getElementById('authSection').style.display = 'none';
                document.getElementById('mainSection').style.display = 'block';
                if (window.startCountdown) window.startCountdown(voucherCode);
                showStatus('Activated successfully!', 'success');
              } else {
                showStatus(response?.error || 'Activation failed', 'error');
              }
            }
          );
        } else {
          newButton.disabled = false;
          newButton.textContent = 'Activate';
          showStatus(result.error || 'Activation failed', 'error');
        }
      } catch (error) {
        console.error('[Enhanced Popup] Error:', error);
        newButton.disabled = false;
        newButton.textContent = 'Activate';
        showStatus('An error occurred.', 'error');
      }
    });
  }

  function showStatus(msg, type) {
    const footerText = document.getElementById('footerText');
    if (footerText) {
      footerText.textContent = msg;
      footerText.style.color = type === 'error' ? '#ef4444' : '#10b981';
      setTimeout(() => {
        footerText.textContent = 'Ready';
        footerText.style.color = '#64748b';
      }, 3000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', interceptActivationButton);
  } else {
    interceptActivationButton();
  }
})();
