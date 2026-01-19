-- ============================================================================
-- PHCorner Extension - Secure Supabase Setup (RPC & RLS)
-- ============================================================================
-- This script secures the Supabase project by:
-- 1. Creating/ensuring tables: user_codes, voucher_devices, extension_config
-- 2. Enabling RLS on all tables
-- 3. Revoking direct table access for anon/authenticated roles
-- 4. Creating SECURITY DEFINER functions for controlled access
-- ============================================================================

-- ============================================================================
-- STEP 1: Table Definitions
-- ============================================================================

-- 1.1 user_codes (Voucher management)
CREATE TABLE IF NOT EXISTS user_codes (
  code TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  device_policy TEXT NOT NULL DEFAULT 'unlimited',
  max_devices INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_codes_device_policy_check CHECK (device_policy IN ('unlimited', 'limited', 'single')),
  CONSTRAINT user_codes_max_devices_check CHECK (
    (device_policy = 'unlimited' AND max_devices IS NULL) OR
    (device_policy = 'single' AND max_devices = 1) OR
    (device_policy = 'limited' AND max_devices > 1)
  )
);

-- 1.2 voucher_devices (Device tracking)
CREATE TABLE IF NOT EXISTS voucher_devices (
  id BIGSERIAL PRIMARY KEY,
  voucher_code TEXT NOT NULL REFERENCES user_codes(code) ON DELETE CASCADE,
  encrypted_install_uuid TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE(voucher_code, encrypted_install_uuid)
);

-- 1.3 extension_config (Sensitive credentials)
CREATE TABLE IF NOT EXISTS extension_config (
  config_key TEXT PRIMARY KEY,
  config_value TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- STEP 2: Security & RLS Configuration
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE user_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE extension_config ENABLE ROW LEVEL SECURITY;

-- Revoke all direct access from anon and authenticated roles
-- This prevents the client from calling /rest/v1/<table> directly
REVOKE ALL ON TABLE user_codes FROM anon, authenticated;
REVOKE ALL ON TABLE voucher_devices FROM anon, authenticated;
REVOKE ALL ON TABLE extension_config FROM anon, authenticated;

-- Ensure service_role still has access (for admin/dashboard)
GRANT ALL ON TABLE user_codes TO service_role;
GRANT ALL ON TABLE voucher_devices TO service_role;
GRANT ALL ON TABLE extension_config TO service_role;

-- ============================================================================
-- STEP 3: Security Definer Functions (RPC)
-- ============================================================================

-- 3.1 Function: activate_voucher
-- Validates voucher, enforces device policy, and registers device
CREATE OR REPLACE FUNCTION activate_voucher(p_voucher_code TEXT, p_encrypted_install_uuid TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER -- Runs with owner privileges
SET search_path = public
AS $$
DECLARE
    v_voucher RECORD;
    v_device_count INTEGER;
    v_activation_key TEXT;
    v_device_id TEXT;
    v_result JSONB;
BEGIN
    -- 1. Find and validate voucher
    SELECT * INTO v_voucher FROM user_codes WHERE code = p_voucher_code AND enabled = true;
    
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid or disabled voucher code.');
    END IF;
    
    -- 2. Check expiration
    IF v_voucher.expires_at IS NOT NULL AND v_voucher.expires_at < NOW() THEN
        RETURN jsonb_build_object('success', false, 'error', 'Voucher has expired.');
    END IF;
    
    -- 3. Check/Register device
    -- Check if device already exists for this voucher
    IF EXISTS (SELECT 1 FROM voucher_devices WHERE voucher_code = p_voucher_code AND encrypted_install_uuid = p_encrypted_install_uuid AND is_active = true) THEN
        -- Update last seen
        UPDATE voucher_devices SET last_seen_at = NOW() 
        WHERE voucher_code = p_voucher_code AND encrypted_install_uuid = p_encrypted_install_uuid;
    ELSE
        -- Check device limit
        IF v_voucher.device_policy != 'unlimited' THEN
            SELECT COUNT(*) INTO v_device_count FROM voucher_devices WHERE voucher_code = p_voucher_code AND is_active = true;
            
            IF (v_voucher.device_policy = 'single' AND v_device_count >= 1) OR 
               (v_voucher.device_policy = 'limited' AND v_device_count >= v_voucher.max_devices) THEN
                RETURN jsonb_build_object('success', false, 'error', 'Device limit reached for this voucher.');
            END IF;
        END IF;
        
        -- Register new device
        INSERT INTO voucher_devices (voucher_code, encrypted_install_uuid)
        VALUES (p_voucher_code, p_encrypted_install_uuid);
    END IF;
    
    -- 4. Fetch credentials from extension_config
    SELECT config_value INTO v_activation_key FROM extension_config WHERE config_key = 'activation_key';
    SELECT config_value INTO v_device_id FROM extension_config WHERE config_key = 'device_id';
    
    -- 5. Return minimal data
    RETURN jsonb_build_object(
        'success', true,
        'activation_key', v_activation_key,
        'device_id', v_device_id,
        'expires_at', v_voucher.expires_at,
        'voucher_code', p_voucher_code
    );
END;
$$;

-- 3.2 Function: get_voucher_expiry
-- Returns only the expiry date for a valid voucher
CREATE OR REPLACE FUNCTION get_voucher_expiry(p_voucher_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_expires_at TIMESTAMPTZ;
BEGIN
    SELECT expires_at INTO v_expires_at FROM user_codes WHERE code = p_voucher_code AND enabled = true;
    
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Voucher not found or disabled.');
    END IF;
    
    RETURN jsonb_build_object('success', true, 'expires_at', v_expires_at);
END;
$$;

-- 3.3 Function: check_voucher_status
-- Minimal check for background session monitoring
CREATE OR REPLACE FUNCTION check_voucher_status(p_voucher_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_voucher RECORD;
BEGIN
    SELECT enabled, expires_at INTO v_voucher FROM user_codes WHERE code = p_voucher_code;
    
    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'not_found');
    END IF;
    
    IF NOT v_voucher.enabled THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'disabled');
    END IF;
    
    IF v_voucher.expires_at IS NOT NULL AND v_voucher.expires_at < NOW() THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'expired');
    END IF;
    
    RETURN jsonb_build_object('valid', true, 'expires_at', v_voucher.expires_at);
END;
$$;

-- Grant EXECUTE on functions to anon role
GRANT EXECUTE ON FUNCTION activate_voucher(TEXT, TEXT) TO anon;
GRANT EXECUTE ON FUNCTION get_voucher_expiry(TEXT) TO anon;
GRANT EXECUTE ON FUNCTION check_voucher_status(TEXT) TO anon;

-- ============================================================================
-- STEP 4: Sample Data (Optional)
-- ============================================================================

-- Insert default configuration values
INSERT INTO extension_config (config_key, config_value, description)
VALUES 
  ('activation_key', 'YOUR_NETFLIX_ACTIVATION_KEY', 'Shared Netflix activation key'),
  ('device_id', 'YOUR_NETFLIX_DEVICE_ID', 'Shared Netflix device ID')
ON CONFLICT (config_key) DO NOTHING;

-- Sample Voucher
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('SECURE2026', true, '2026-12-31 23:59:59', 'unlimited', NULL)
ON CONFLICT (code) DO NOTHING;
