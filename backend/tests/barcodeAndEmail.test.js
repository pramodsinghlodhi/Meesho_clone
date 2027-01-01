import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCode128Png,
  generatePackingSlipPdf,
  generateShippingLabelPdf,
} from '../src/services/invoicePdf.service.js';
import { buildResendPayload } from '../src/config/emailTransporter.js';

const mockSupplier = {
  storeName: 'Trendz Fashion Hub',
  gstin: '27AABCU9603R1ZM',
  warehouseAddress: '42 Textile Market, Surat, Gujarat 395002',
  warehousePhone: '9876543210',
};

const mockOrder = {
  id: 'ord_1234567890abcdef',
  createdAt: '2026-05-01T10:30:00.000Z',
  paymentMethod: 'COD',
  totalAmount: 1498,
  shippingAddress: {
    fullName: 'Aarav Sharma',
    phone: '9812345678',
    addressLine1: '15 MG Road',
    addressLine2: 'Near Metro Station',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
    awb: 'AWB123456789',
    courierPartner: 'Delhivery Express',
  },
  items: [
    {
      quantity: 2,
      price: 749,
      product: {
        title: 'Cotton Kurta Set',
        sku: 'KURTA-BLU-M',
        barcode: '8901234567890',
      },
    },
  ],
};

describe('bwip-js Code128 Barcodes, Packing Slip PDF, Shipping Label PDF & Resend Email', () => {
  it('generateCode128Png returns a valid PNG buffer', async () => {
    const pngBuffer = await generateCode128Png('AWB123456');
    assert.ok(Buffer.isBuffer(pngBuffer), 'Expected Buffer');
    assert.ok(pngBuffer.length > 100, 'Expected non-empty PNG buffer');
    // PNG magic header: 0x89 0x50 0x4E 0x47
    assert.equal(pngBuffer[0], 0x89);
    assert.equal(pngBuffer[1], 0x50);
    assert.equal(pngBuffer[2], 0x4e);
    assert.equal(pngBuffer[3], 0x47);
  });

  it('generatePackingSlipPdf returns a valid PDF buffer', async () => {
    const pdfBuffer = await generatePackingSlipPdf(mockOrder, mockSupplier);
    assert.ok(Buffer.isBuffer(pdfBuffer), 'Expected Buffer');
    assert.ok(pdfBuffer.length > 500, 'Expected non-empty PDF buffer');
    assert.equal(pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
  });

  it('generateShippingLabelPdf returns a valid PDF buffer', async () => {
    const pdfBuffer = await generateShippingLabelPdf(mockOrder, mockSupplier);
    assert.ok(Buffer.isBuffer(pdfBuffer), 'Expected Buffer');
    assert.ok(pdfBuffer.length > 500, 'Expected non-empty PDF buffer');
    assert.equal(pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
  });

  it('buildResendPayload formats from, to (array), subject, html, and text properly', () => {
    const payloadSingle = buildResendPayload({
      from: 'orders@mshoppy.com',
      to: 'customer@example.com',
      subject: 'Order Confirmed',
      html: '<p>Thanks for your order!</p>',
      text: 'Thanks for your order!',
    });

    assert.equal(payloadSingle.from, 'orders@mshoppy.com');
    assert.deepEqual(payloadSingle.to, ['customer@example.com']);
    assert.equal(payloadSingle.subject, 'Order Confirmed');
    assert.equal(payloadSingle.html, '<p>Thanks for your order!</p>');
    assert.equal(payloadSingle.text, 'Thanks for your order!');

    const payloadArray = buildResendPayload({
      from: 'orders@mshoppy.com',
      to: ['a@example.com', 'b@example.com'],
      subject: 'Batch Notice',
      text: 'Hello',
    });

    assert.deepEqual(payloadArray.to, ['a@example.com', 'b@example.com']);
    assert.equal(payloadArray.html, undefined);
    assert.equal(payloadArray.text, 'Hello');
  });
});
