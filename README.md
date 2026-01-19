# PHCorner Extension v2.5.0 - Simple Edition

Chrome extension for Netflix access using voucher codes with device management.

---

## 🎯 Overview

This version keeps your existing `user_codes` table as the single source of truth. **Voucher codes are the only way to access the app.**

### What's Added

- ✅ Device limit enforcement per voucher
- ✅ Encrypted device tracking
- ✅ Minimal new tables (only 2)
- ✅ Your existing `user_codes` table enhanced (not replaced)
- ✅ Backward compatible with existing vouchers

---

## 📊 Database Structure

### Your Existing Table: `user_codes` (Enhanced)

```sql
user_codes
├── code (text, PRIMARY KEY) ← Voucher code
├── enabled (boolean) ← Is voucher active?
├── expires_at (timestamptz) ← Expiration date
├── device_policy (text) ← NEW: "unlimited", "limited", or "single"
├── max_devices (integer) ← NEW: Max devices allowed
├── created_at (timestamptz) ← NEW: Creation timestamp
└── updated_at (timestamptz) ← NEW: Last update timestamp
```

**Changes**: Only adds 4 columns. Your existing vouchers automatically get `device_policy='unlimited'`.

### New Table: `voucher_devices` (Device Tracking)

```sql
voucher_devices
├── id (bigserial)
├── voucher_code (text) ← Links to user_codes.code
├── encrypted_install_uuid (text) ← Encrypted device ID
├── first_seen_at (timestamptz)
├── last_seen_at (timestamptz)
└── is_active (boolean)
```

**Purpose**: Track which devices have activated each voucher.

### New Table: `global_config` (System Settings)

```sql
global_config
├── key (text, PRIMARY KEY)
├── value (text)
└── description (text)
```

**Purpose**: Store Netflix credentials centrally.

---

## 🚀 Installation

### Step 1: Run SQL Setup

1. Open Supabase SQL Editor
2. Copy and paste the entire `SIMPLE_SETUP.sql` file
3. Click **Run**
4. Wait for "Success" message

### Step 2: Update Configuration

```sql
UPDATE global_config 
SET value = 'YOUR_ACTUAL_NETFLIX_KEY' 
WHERE key = 'activation_key';

UPDATE global_config 
SET value = 'YOUR_ACTUAL_DEVICE_ID' 
WHERE key = 'device_id';
```

### Step 3: Load Extension

1. Go to `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `PHCorner-Simple` folder

### Step 4: Test

1. Click the extension icon
2. Enter a voucher code
3. Click **Activate**
4. Should see "Activated successfully!"

---

## 📝 Creating Vouchers

### Unlimited Devices (Default)

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('PREMIUM2026', true, '2026-12-31 23:59:59', 'unlimited', NULL);
```

**Result**: Any number of devices can use this code.

### Single Device Only

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('TRIAL2026', true, '2026-01-31 23:59:59', 'single', 1);
```

**Result**: Only 1 device can use this code.

### Limited (3 Devices)

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('FAMILY2026', true, '2026-12-31 23:59:59', 'limited', 3);
```

**Result**: Up to 3 devices can use this code.

### Limited (5 Devices)

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('GROUP2026', true, '2026-12-31 23:59:59', 'limited', 5);
```

**Result**: Up to 5 devices can use this code.

### Lifetime Unlimited

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('LIFETIME', true, NULL, 'unlimited', NULL);
```

**Result**: Never expires, unlimited devices.

---

## 🔍 Monitoring

### View All Vouchers with Device Count

```sql
SELECT * FROM voucher_summary
ORDER BY created_at DESC;
```

Output:
```
voucher_code | enabled | expires_at | device_policy | active_devices | status
-------------|---------|------------|---------------|----------------|------------------
PREMIUM2026  | true    | 2026-12-31 | unlimited     | 5              | Active (Unlimited)
FAMILY2026   | true    | 2026-12-31 | limited       | 3              | Full (3/3)
TRIAL2026    | true    | 2026-01-31 | single        | 1              | Full (1/1)
```

### View Devices for a Specific Voucher

```sql
SELECT 
  voucher_code,
  encrypted_install_uuid,
  first_seen_at,
  last_seen_at,
  is_active
FROM voucher_devices
WHERE voucher_code = 'PREMIUM2026'
ORDER BY last_seen_at DESC;
```

### Disable a Device

```sql
UPDATE voucher_devices
SET is_active = false
WHERE voucher_code = 'PREMIUM2026'
AND encrypted_install_uuid = 'abc123...';
```

### Disable a Voucher

```sql
UPDATE user_codes
SET enabled = false
WHERE code = 'PREMIUM2026';
```

### Delete a Voucher (and all its devices)

```sql
-- First delete devices
DELETE FROM voucher_devices WHERE voucher_code = 'PREMIUM2026';

-- Then delete voucher
DELETE FROM user_codes WHERE code = 'PREMIUM2026';
```

---

## 🎯 Device Policies Explained

| Policy | Description | Example Use Case |
|--------|-------------|------------------|
| **unlimited** | Any number of devices | Premium subscribers |
| **single** | Only 1 device | Trial accounts |
| **limited** | Up to N devices | Family plans (3-5 devices) |

### How Device Limits Work

1. **First Device**: Always allowed (registers the device)
2. **Same Device Again**: Always allowed (updates last_seen_at)
3. **New Device**: Checked against policy
   - If unlimited → Allow
   - If under limit → Allow and register
   - If at limit → Deny with error message

---

## 🔒 Security Features

**Encrypted Device IDs**: Device identifiers are encrypted using HMAC-SHA256 before storage.

**One-Way Hashing**: Encrypted values cannot be reversed to obtain original UUIDs.

**Browser Console Protection**: Even if someone opens the console, they only see encrypted hashes.

**Fail-Safe Design**: If device registration fails, user can still log in (fail-open).

---

## 🧪 Testing

### Test Scenario 1: Unlimited Voucher

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('TEST_UNLIMITED', true, '2026-12-31', 'unlimited', NULL);
```

**Expected**: Activate on multiple devices, all should succeed.

### Test Scenario 2: Single Device Voucher

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('TEST_SINGLE', true, '2026-12-31', 'single', 1);
```

**Expected**:
- First device: ✅ Success
- Second device: ❌ "Device limit of 1 has been reached"
- First device again: ✅ Success (recognized)

### Test Scenario 3: Limited (2) Voucher

```sql
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('TEST_LIMITED', true, '2026-12-31', 'limited', 2);
```

**Expected**:
- Device 1: ✅ Success
- Device 2: ✅ Success
- Device 3: ❌ "Device limit of 2 has been reached"

---

## 🐛 Troubleshooting

### "Invalid, disabled, or expired voucher code"

**Check voucher exists and is enabled:**
```sql
SELECT code, enabled, expires_at FROM user_codes WHERE code = 'YOUR_CODE';
```

**Fix:**
```sql
UPDATE user_codes SET enabled = true WHERE code = 'YOUR_CODE';
```

### "Device limit has been reached"

**Check device count:**
```sql
SELECT * FROM voucher_summary WHERE voucher_code = 'YOUR_CODE';
```

**Options:**
1. Increase limit: `UPDATE user_codes SET max_devices = 5 WHERE code = 'YOUR_CODE';`
2. Remove a device: `UPDATE voucher_devices SET is_active = false WHERE voucher_code = 'YOUR_CODE' AND id = 123;`
3. Change to unlimited: `UPDATE user_codes SET device_policy = 'unlimited', max_devices = NULL WHERE code = 'YOUR_CODE';`

### "Configuration error"

**Check global config:**
```sql
SELECT * FROM global_config;
```

**Fix:**
```sql
UPDATE global_config SET value = 'YOUR_NETFLIX_KEY' WHERE key = 'activation_key';
UPDATE global_config SET value = 'YOUR_DEVICE_ID' WHERE key = 'device_id';
```

### Extension won't load

1. Check Chrome console for errors (F12)
2. Verify all files are present
3. Try reloading: `chrome://extensions/` → Click reload icon
4. Check manifest.json is valid JSON

---

## 📋 Quick Reference

### Common SQL Commands

```sql
-- Create unlimited voucher
INSERT INTO user_codes (code, enabled, expires_at, device_policy)
VALUES ('CODE123', true, '2026-12-31', 'unlimited');

-- Create limited voucher (3 devices)
INSERT INTO user_codes (code, enabled, expires_at, device_policy, max_devices)
VALUES ('CODE456', true, '2026-12-31', 'limited', 3);

-- View all vouchers
SELECT * FROM voucher_summary;

-- View devices for a voucher
SELECT * FROM voucher_devices WHERE voucher_code = 'CODE123';

-- Disable a voucher
UPDATE user_codes SET enabled = false WHERE code = 'CODE123';

-- Remove a device
UPDATE voucher_devices SET is_active = false 
WHERE voucher_code = 'CODE123' AND encrypted_install_uuid = 'abc...';

-- Change voucher to unlimited
UPDATE user_codes 
SET device_policy = 'unlimited', max_devices = NULL 
WHERE code = 'CODE123';
```

---

## 📚 Files Included

- `validation.js` - Voucher validation and device management
- `popup-enhanced.js` - Enhanced UI with device checking
- `SIMPLE_SETUP.sql` - Database setup script
- `SIMPLE_SCHEMA_DESIGN.md` - Detailed schema documentation
- `README.md` - This file
- All original extension files (untouched)

---

## ✅ What's Different from Original

| Feature | Original | v2.5.0 Simple |
|---------|----------|---------------|
| **Access Method** | Direct Netflix key | Voucher code only |
| **Device Tracking** | None | Encrypted tracking |
| **Device Limits** | None | Per-voucher policies |
| **Expiration** | None | Per-voucher dates |
| **Central Config** | None | global_config table |
| **Monitoring** | None | voucher_summary view |

---

## 🎓 Best Practices

1. **Always set expiration dates** for vouchers (except lifetime ones)
2. **Use unlimited policy** for trusted users
3. **Use single policy** for trial accounts
4. **Use limited policy** for family/group plans
5. **Monitor device usage** regularly with `voucher_summary` view
6. **Back up your database** before making changes
7. **Test vouchers** before distributing to users

---

## 👥 Support

For issues or questions:
1. Check the troubleshooting section
2. Review `SIMPLE_SCHEMA_DESIGN.md` for detailed explanations
3. Check Supabase logs for database errors
4. Check Chrome console (F12) for extension errors

---

**Version**: 2.5.0  
**Date**: January 13, 2026  
**License**: MIT

---

**Ready to deploy!** 🚀 Follow the installation steps and start creating vouchers!
