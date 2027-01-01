import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encryptSecret,
  decryptSecret,
  maskSecret,
  sanitizeGatewayForClient,
  sanitizeGatewayForPublic,
  isSafeHttpOrUploadUrl,
  normalizeCustomDomain,
} from '../src/utils/shopGatewayCrypto.util.js';

import {
  haversineDistanceKm,
  rankNearbyDrivers,
} from '../src/utils/geoDispatch.util.js';

// ---------------------------------------------------------------------------
// shopGatewayCrypto.util.js
// ---------------------------------------------------------------------------

test('encryptSecret and decryptSecret perform AES-256-GCM round-trip', () => {
  const secret = 'rzp_live_SuperSecretKey_2027!@#';
  const encrypted1 = encryptSecret(secret);
  const encrypted2 = encryptSecret(secret);

  assert.equal(typeof encrypted1, 'string');
  const parts = encrypted1.split(':');
  assert.equal(parts.length, 3);
  assert.equal(parts[0].length, 24); // 12-byte IV in hex
  assert.equal(parts[1].length, 32); // 16-byte GCM auth tag in hex
  assert.ok(parts[2].length > 0);
  assert.notEqual(encrypted1, encrypted2); // Random IV per call

  assert.equal(decryptSecret(encrypted1), secret);
  assert.equal(decryptSecret(encrypted2), secret);
});

test('encryptSecret returns null for empty or non-string inputs', () => {
  assert.equal(encryptSecret(''), null);
  assert.equal(encryptSecret(null), null);
  assert.equal(encryptSecret(undefined), null);
  assert.equal(encryptSecret(12345), null);
  assert.equal(encryptSecret({}), null);
});

test('decryptSecret returns null for invalid, malformed, or tampered payloads', () => {
  const encrypted = encryptSecret('secret_value_9999');
  const [ivHex, authTagHex, cipherHex] = encrypted.split(':');

  // Tamper with ciphertext
  const flippedChar = cipherHex[0] === 'a' ? 'b' : 'a';
  const tamperedCipher = `${ivHex}:${authTagHex}:${flippedChar}${cipherHex.slice(1)}`;
  assert.equal(decryptSecret(tamperedCipher), null);

  // Tamper with authTag
  const flippedTagChar = authTagHex[0] === 'a' ? 'b' : 'a';
  const tamperedTag = `${ivHex}:${flippedTagChar}${authTagHex.slice(1)}:${cipherHex}`;
  assert.equal(decryptSecret(tamperedTag), null);

  // Malformed payloads
  assert.equal(decryptSecret(null), null);
  assert.equal(decryptSecret(undefined), null);
  assert.equal(decryptSecret(''), null);
  assert.equal(decryptSecret('not-a-valid-payload'), null);
  assert.equal(decryptSecret('aa:bb'), null);
  assert.equal(decryptSecret('zzzz:zzzz:zzzz'), null);
});

test('maskSecret masks short and long secrets properly', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret(null), '');
  assert.equal(maskSecret(undefined), '');
  assert.equal(maskSecret('a'), '••••');
  assert.equal(maskSecret('abcd'), '••••');
  assert.equal(maskSecret('rzp_live_123456'), '••••••••3456');
});

test('sanitizeGatewayForClient never leaks keySecretEncrypted or raw keySecret', () => {
  const rawSecret = 'rzp_test_9876543210';
  const encrypted = encryptSecret(rawSecret);

  const sanitized = sanitizeGatewayForClient({
    provider: 'RAZORPAY',
    keyId: 'rzp_test_keyid',
    keySecretEncrypted: encrypted,
    upiId: 'shop@okaxis',
    isActive: true,
  });

  assert.deepEqual(sanitized, {
    provider: 'RAZORPAY',
    keyId: 'rzp_test_keyid',
    hasKeySecret: true,
    keySecretMasked: '••••••••3210',
    upiId: 'shop@okaxis',
    isActive: true,
  });
  assert.equal('keySecretEncrypted' in sanitized, false);
  assert.equal('keySecret' in sanitized, false);

  const emptySanitized = sanitizeGatewayForClient(null);
  assert.deepEqual(emptySanitized, {
    provider: 'PLATFORM',
    keyId: '',
    hasKeySecret: false,
    keySecretMasked: '',
    upiId: '',
    isActive: false,
  });

  const corruptSanitized = sanitizeGatewayForClient({
    provider: 'RAZORPAY',
    keyId: 'rzp_1',
    keySecretEncrypted: 'corrupt:payload:data',
    isActive: false,
  });
  assert.equal(corruptSanitized.hasKeySecret, true);
  assert.equal(corruptSanitized.keySecretMasked, '••••');
});

test('sanitizeGatewayForPublic strips secret metadata and enforces active provider shape', () => {
  const encrypted = encryptSecret('rzp_live_secret_9999');

  const rzpPublic = sanitizeGatewayForPublic({
    provider: 'RAZORPAY',
    keyId: 'rzp_live_keyid',
    keySecretEncrypted: encrypted,
    upiId: 'merchant@upi',
    isActive: true,
  });
  assert.deepEqual(rzpPublic, {
    provider: 'RAZORPAY',
    isActive: true,
    keyId: 'rzp_live_keyid',
  });
  assert.equal('keySecretEncrypted' in rzpPublic, false);
  assert.equal('keySecretMasked' in rzpPublic, false);
  assert.equal('hasKeySecret' in rzpPublic, false);

  const upiPublic = sanitizeGatewayForPublic({
    provider: 'UPI',
    keyId: 'ignored',
    keySecretEncrypted: encrypted,
    upiId: 'shop@okaxis',
    isActive: true,
  });
  assert.deepEqual(upiPublic, {
    provider: 'UPI',
    isActive: true,
    upiId: 'shop@okaxis',
  });
  assert.equal('keySecretEncrypted' in upiPublic, false);
  assert.equal('keySecretMasked' in upiPublic, false);
  assert.equal('hasKeySecret' in upiPublic, false);

  assert.deepEqual(sanitizeGatewayForPublic(null), { provider: 'PLATFORM', isActive: false });
  assert.deepEqual(
    sanitizeGatewayForPublic({ provider: 'RAZORPAY', keyId: 'rzp_1', isActive: false }),
    { provider: 'PLATFORM', isActive: false }
  );
  assert.deepEqual(
    sanitizeGatewayForPublic({ provider: 'PLATFORM', keyId: 'rzp_1', isActive: true }),
    { provider: 'PLATFORM', isActive: false }
  );
});

test('isSafeHttpOrUploadUrl allows safe http(s) and /uploads/ paths and rejects unsafe schemes', () => {
  assert.equal(isSafeHttpOrUploadUrl(''), true);
  assert.equal(isSafeHttpOrUploadUrl('   '), true);
  assert.equal(isSafeHttpOrUploadUrl(null), true);
  assert.equal(isSafeHttpOrUploadUrl(undefined), true);
  assert.equal(isSafeHttpOrUploadUrl('https://cdn.example.com/logo.png'), true);
  assert.equal(isSafeHttpOrUploadUrl('http://localhost:5000/uploads/banner.jpg'), true);
  assert.equal(isSafeHttpOrUploadUrl('/uploads/shops/logo-123.png'), true);

  assert.equal(isSafeHttpOrUploadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpOrUploadUrl('  JaVaScRiPt:alert(1)'), false);
  assert.equal(isSafeHttpOrUploadUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpOrUploadUrl('data:image/png;base64,AAAA'), false);
  assert.equal(isSafeHttpOrUploadUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHttpOrUploadUrl('/uploads/../secret.txt'), false);
  assert.equal(isSafeHttpOrUploadUrl('/uploads/sub\\..\\file.png'), false);
  assert.equal(isSafeHttpOrUploadUrl('//evil.example.com/a.png'), false);
  assert.equal(isSafeHttpOrUploadUrl('/relative/path.png'), false);
  assert.equal(isSafeHttpOrUploadUrl(12345), false);
});

test('normalizeCustomDomain normalizes valid hosts and rejects invalid/local/IP hosts', () => {
  assert.equal(normalizeCustomDomain('Shop.MyBrand.com/path'), 'shop.mybrand.com');
  assert.equal(normalizeCustomDomain('  https://WWW.Example-Store.IN:8443/products?a=1  '), 'www.example-store.in');
  assert.equal(normalizeCustomDomain('http://sub.domain.co.uk.'), 'sub.domain.co.uk');

  assert.equal(normalizeCustomDomain(''), null);
  assert.equal(normalizeCustomDomain('   '), null);
  assert.equal(normalizeCustomDomain(null), null);
  assert.equal(normalizeCustomDomain('localhost'), null);
  assert.equal(normalizeCustomDomain('http://localhost:3000/test'), null);
  assert.equal(normalizeCustomDomain('store.local'), null);
  assert.equal(normalizeCustomDomain('admin.internal'), null);
  assert.equal(normalizeCustomDomain('127.0.0.1'), null);
  assert.equal(normalizeCustomDomain('http://192.168.1.1'), null);
  assert.equal(normalizeCustomDomain('::1'), null);
  assert.equal(normalizeCustomDomain('[::1]:8080'), null);
  assert.equal(normalizeCustomDomain('singlelabel'), null);
  assert.equal(normalizeCustomDomain('bad..domain.com'), null);
  assert.equal(normalizeCustomDomain('-bad.com'), null);
  assert.equal(normalizeCustomDomain('bad-.com'), null);
});

test('encryptSecret throws in production when GATEWAY_ENCRYPTION_KEY and JWT_SECRET are missing', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevGwKey = process.env.GATEWAY_ENCRYPTION_KEY;
  const prevJwtSecret = process.env.JWT_SECRET;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.GATEWAY_ENCRYPTION_KEY;
    delete process.env.JWT_SECRET;

    assert.throws(
      () => encryptSecret('rzp_live_secret'),
      /GATEWAY_ENCRYPTION_KEY or JWT_SECRET must be set in production/
    );
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;

    if (prevGwKey === undefined) delete process.env.GATEWAY_ENCRYPTION_KEY;
    else process.env.GATEWAY_ENCRYPTION_KEY = prevGwKey;

    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
  }
});

// ---------------------------------------------------------------------------
// geoDispatch.util.js
// ---------------------------------------------------------------------------

test('haversineDistanceKm computes accurate rounded distance and handles null/invalid args', () => {
  assert.equal(haversineDistanceKm(12.9716, 77.5946, 12.9716, 77.5946), 0);

  // Bengaluru MG Road to Koramangala (~5.19 km)
  const dist = haversineDistanceKm(12.9716, 77.5946, 12.9352, 77.6245);
  assert.equal(typeof dist, 'number');
  assert.ok(dist > 4.5 && dist < 6.0, `Expected ~5.19 km, got ${dist}`);
  assert.equal(dist, Math.round(dist * 100) / 100);

  assert.equal(haversineDistanceKm(null, 77.59, 12.93, 77.62), null);
  assert.equal(haversineDistanceKm(12.97, undefined, 12.93, 77.62), null);
  assert.equal(haversineDistanceKm(12.97, 77.59, NaN, 77.62), null);
  assert.equal(haversineDistanceKm(12.97, 77.59, 12.93, Infinity), null);
  assert.equal(haversineDistanceKm('12.97', 77.59, 12.93, 77.62), null);
});

test('rankNearbyDrivers filters offline/unapproved riders and ranks by radius, pincode, distance, and load', () => {
  const originLat = 12.9716;
  const originLon = 77.5946;

  const riders = [
    // Offline rider - should be excluded
    {
      id: 'r-offline',
      name: 'Offline Rider',
      phone: '9000000001',
      vehicleType: 'BIKE',
      vehicleNumber: 'KA01AA0001',
      isOnline: false,
      kycStatus: 'APPROVED',
      currentLatitude: 12.9716,
      currentLongitude: 77.5946,
      servicePincodes: ['560001'],
    },
    // Pending KYC rider - should be excluded
    {
      id: 'r-pending',
      name: 'Pending KYC',
      phone: '9000000002',
      vehicleType: 'BIKE',
      vehicleNumber: 'KA01AA0002',
      isOnline: true,
      kycStatus: 'PENDING',
      currentLatitude: 12.9716,
      currentLongitude: 77.5946,
      servicePincodes: ['560001'],
    },
    // Outside radius, no pincode match
    {
      id: 'r-far-nomatch',
      name: 'Far No Match',
      phone: '9000000003',
      vehicleType: 'VAN',
      vehicleNumber: 'KA01AA0003',
      isOnline: true,
      kycStatus: 'APPROVED',
      currentLatitude: 13.0827,
      currentLongitude: 77.5946, // ~12.35 km away
      servicePincodes: ['560099'],
      _count: { runsheets: 0 },
    },
    // Within radius, no pincode match
    {
      id: 'r-near-nomatch',
      name: 'Near No Match',
      phone: '9000000004',
      vehicleType: 'BIKE',
      vehicleNumber: 'KA01AA0004',
      isOnline: true,
      kycStatus: 'APPROVED',
      currentLatitude: 12.9800,
      currentLongitude: 77.6000, // ~1.1 km away
      servicePincodes: ['560002'],
      _count: { runsheets: 1 },
    },
    // Within radius + warehouse pincode match
    {
      id: 'r-best',
      name: 'Best Match',
      phone: '9000000005',
      vehicleType: 'BIKE',
      vehicleNumber: 'KA01AA0005',
      isOnline: true,
      kycStatus: 'APPROVED',
      currentLatitude: 12.9750,
      currentLongitude: 77.5960, // ~0.41 km away
      servicePincodes: [],
      assignedWarehouse: { pincode: ' 560001 ' },
      _count: { runsheets: 2 },
    },
    // Null lat/lon but pincode match
    {
      id: 'r-nullloc-match',
      name: 'Null Loc Match',
      phone: '9000000006',
      vehicleType: 'SCOOTER',
      vehicleNumber: 'KA01AA0006',
      isOnline: true,
      kycStatus: 'APPROVED',
      currentLatitude: null,
      currentLongitude: null,
      servicePincodes: [' 560001'],
      activeStopsCount: 3,
    },
  ];

  const ranked = rankNearbyDrivers({
    originLat,
    originLon,
    destinationPincode: '560001',
    riders,
    maxRadiusKm: 5,
  });

  assert.equal(ranked.length, 4);
  assert.deepEqual(
    ranked.map((r) => r.id),
    ['r-best', 'r-near-nomatch', 'r-far-nomatch', 'r-nullloc-match']
  );

  // Verify best match fields
  assert.equal(ranked[0].withinRadius, true);
  assert.equal(ranked[0].pincodeMatch, true);
  assert.equal(ranked[0].activeStopsCount, 2);
  assert.ok(Number.isFinite(ranked[0].matchScore));

  // Verify null lat/lon rider does not produce NaN
  const nullLoc = ranked.find((r) => r.id === 'r-nullloc-match');
  assert.equal(nullLoc.distanceKm, null);
  assert.equal(nullLoc.withinRadius, false);
  assert.equal(nullLoc.pincodeMatch, true);
  assert.equal(nullLoc.activeStopsCount, 3);
  assert.equal(Number.isFinite(nullLoc.matchScore), true);
  // 0 (radius) + 500 (pincode) - 999 (distance) - 6 (3*2) = -505
  assert.equal(nullLoc.matchScore, -505);
});
