// ============================================================================
// PHCorner Extension - Validation Module (Secure RPC Version)
// ============================================================================
// Version: 4.0.0
// This version uses secure RPC calls instead of direct table access.
// ============================================================================

// Security Constants
const DEVICE_ENCRYPTION_KEY = 'phcorner-device-key-2025-v1';
const STORAGE_ENCRYPTION_SALT = 'phcorner-storage-salt-2025';

// ============================================================================
// Secure Device Fingerprinting
// ============================================================================

/**
 * Generate a comprehensive device fingerprint based on browser characteristics
 */
async function generateDeviceFingerprint() {
  try {
    const components = [];
    components.push(`screen:${screen.width}x${screen.height}x${screen.colorDepth}`);
    components.push(`avail:${screen.availWidth}x${screen.availHeight}`);
    components.push(`tz:${Intl.DateTimeFormat().resolvedOptions().timeZone}`);
    components.push(`tzoffset:${new Date().getTimezoneOffset()}`);
    components.push(`lang:${navigator.language}`);
    components.push(`langs:${navigator.languages.join(',')}`);
    components.push(`cores:${navigator.hardwareConcurrency || 'unknown'}`);
    components.push(`memory:${navigator.deviceMemory || 'unknown'}`);
    components.push(`platform:${navigator.platform}`);
    components.push(`ua:${navigator.userAgent}`);
    components.push(`cookies:${navigator.cookieEnabled}`);
    components.push(`dnt:${navigator.doNotTrack || 'unspecified'}`);

    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        if (debugInfo) {
          components.push(`gpu:${gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)}`);
        }
      }
    } catch (e) {}

    const fingerprintString = components.join('|');
    const encoder = new TextEncoder();
    const data = encoder.encode(fingerprintString);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (error) {
    console.error('[Security] Error generating fingerprint:', error);
    return `fallback_${Date.now()}_${Math.random()}`;
  }
}

/**
 * Encrypt data for secure storage
 */
async function encryptStorageData(data) {
  try {
    const encoder = new TextEncoder();
    const jsonData = JSON.stringify(data);
    const keyMaterial = encoder.encode(chrome.runtime.id + STORAGE_ENCRYPTION_SALT);
    const keyHash = await crypto.subtle.digest('SHA-256', keyMaterial);
    const key = await crypto.subtle.importKey('raw', keyHash, { name: 'AES-GCM' }, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, encoder.encode(jsonData));
    const combined = new Uint8Array(iv.length + encryptedBuffer.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(encryptedBuffer), iv.length);
    return btoa(String.fromCharCode.apply(null, combined));
  } catch (error) {
    console.error('[Security] Encryption error:', error);
    return null;
  }
}

/**
 * Decrypt data from secure storage
 */
async function decryptStorageData(encryptedData) {
  try {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const keyMaterial = encoder.encode(chrome.runtime.id + STORAGE_ENCRYPTION_SALT);
    const keyHash = await crypto.subtle.digest('SHA-256', keyMaterial);
    const key = await crypto.subtle.importKey('raw', keyHash, { name: 'AES-GCM' }, false, ['decrypt']);
    const combined = Uint8Array.from(atob(encryptedData), c => c.charCodeAt(0));
    const iv = combined.slice(0, 12);
    const encrypted = combined.slice(12);
    const decryptedBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, encrypted);
    return JSON.parse(decoder.decode(decryptedBuffer));
  } catch (error) {
    console.error('[Security] Decryption error:', error);
    return null;
  }
}

/**
 * Get or create secure device ID
 */
async function getOrCreateSecureDeviceId() {
  const currentFingerprint = await generateDeviceFingerprint();
  return new Promise((resolve) => {
    chrome.storage.local.get(['secure_device_data'], async (result) => {
      if (result.secure_device_data) {
        const storedData = await decryptStorageData(result.secure_device_data);
        if (storedData && storedData.fingerprint === currentFingerprint) {
          resolve(storedData.deviceId);
          return;
        }
      }
      const newSeed = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
      const newDeviceId = `${currentFingerprint.substring(0, 16)}_${newSeed}`;
      const deviceData = { deviceId: newDeviceId, fingerprint: currentFingerprint, seed: newSeed, created: Date.now() };
      const encryptedData = await encryptStorageData(deviceData);
      if (encryptedData) {
        chrome.storage.local.set({ secure_device_data: encryptedData }, () => resolve(newDeviceId));
      } else {
        resolve(`fallback_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`);
      }
    });
  });
}

/**
 * Encrypts the device ID for server storage
 */
async function encryptDeviceId(deviceId) {
  try {
    const encoder = new TextEncoder();
    const keyData = encoder.encode(DEVICE_ENCRYPTION_KEY);
    const cryptoKey = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(deviceId));
    const hashArray = Array.from(new Uint8Array(signature));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 32);
  } catch (error) {
    return 'fallback_' + Math.abs(deviceId.split('').reduce((a, b) => (((a << 5) - a) + b.charCodeAt(0)) | 0, 0)).toString(16);
  }
}

// ============================================================================
// Main Validation Flow (RPC-based)
// ============================================================================

/**
 * Complete validation flow using secure RPC
 */
async function validateVoucherWithDeviceCheck(voucherCode) {
  try {
    // 1. Get secure device ID
    const secureDeviceId = await getOrCreateSecureDeviceId();
    const encryptedDeviceId = await encryptDeviceId(secureDeviceId);

    // 2. Call secure RPC for activation
    // This single call validates voucher, checks device limits, registers device, and returns credentials
    const result = await window.supabaseRpc('activate_voucher', {
      p_voucher_code: voucherCode,
      p_encrypted_install_uuid: encryptedDeviceId
    });

    if (!result) {
      return { success: false, error: 'Connection error. Please check your internet.' };
    }

    if (!result.success) {
      return { success: false, error: result.error };
    }

    // Return success with credentials
    return {
      success: true,
      activationKey: result.activation_key,
      deviceId: result.device_id,
      expiresAt: result.expires_at
    };
  } catch (error) {
    console.error('[Validation] Critical error:', error);
    return { success: false, error: 'An unexpected error occurred.' };
  }
}

// Export functions
if (typeof window !== 'undefined') {
  window.validateVoucherWithDeviceCheck = validateVoucherWithDeviceCheck;
  window.generateDeviceFingerprint = generateDeviceFingerprint;
  window.getOrCreateSecureDeviceId = getOrCreateSecureDeviceId;
}
