import { buildInvoiceTaxDetails } from '../utils/invoiceTax.util.js';
import PDFDocument from 'pdfkit';
import bwipjs from 'bwip-js';
import { maskPhoneNumber, getVirtualPilotNumber } from './telephony.service.js';
import { ensureOrderAwb } from '../utils/awbTracking.util.js';

/**
 * Generates a scannable Code128 barcode as a PNG buffer using bwip-js.
 * @param {string} text - Text/AWB/Order ID to encode
 * @returns {Promise<Buffer>}
 */
export async function generateCode128Png(text) {
  return bwipjs.toBuffer({
    bcid: 'code128',
    text: String(text || 'UNKNOWN'),
    scale: 3,
    height: 10,
    includetext: true,
    textxalign: 'center',
    backgroundcolor: 'FFFFFF',
  });
}

async function safeGenerateCode128Png(text) {
  try {
    return await generateCode128Png(text);
  } catch (err) {
    console.warn(`[InvoicePdfService] Failed to generate Code128 barcode for "${text}":`, err?.message || err);
    return null;
  }
}

function collectPdfBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));
  });
}

/**
 * Draw a single 4x6 Thermal Shipping Label on the current page of doc
 * Page dimensions: 288 x 432 pt (4 x 6 inches)
 */
export function drawThermalShippingLabelPage(doc, order, supplier = {}, barcodePngBuffer = null) {
  const primarySupplierName = supplier?.storeName || supplier?.businessName || supplier?.tradeName || supplier?.fullName || supplier?.name || 'Supplier';
  const supplierGstin = supplier?.gstin || supplier?.gstDetails?.gstin || supplier?.gstNumber || '';
  const supplierAddress = supplier?.warehouseAddress || supplier?.pickupAddress || supplier?.station || supplier?.address || '';
  const supplierPhone = supplier?.warehousePhone || supplier?.phone || '';

  const { shipping } = ensureOrderAwb(order);

  const customerName = shipping.fullName || shipping.name || order.user?.fullName || order.user?.name || 'Valued Customer';
  const rawCustomerPhone = shipping.phone || order.user?.phone || '';
  const customerPhone = maskPhoneNumber(rawCustomerPhone);
  const virtualHelpline = getVirtualPilotNumber();
  const customerAddress = [
    shipping.addressLine1 || shipping.street || shipping.address || shipping.details,
    shipping.addressLine2,
    shipping.city,
    shipping.state,
    shipping.pincode || shipping.pin,
  ].filter(Boolean).join(', ') || 'Address on file';

  const courierName = shipping.courierPartner || shipping.courier || 'Delhivery Express';
  const awbNumber = shipping.awb || shipping.trackingNumber || `DEL-${order.id.slice(0, 8).toUpperCase()}`;
  const isCod = (order.paymentMethod || 'COD').toUpperCase() === 'COD';
  const scopedItemsTotal = Array.isArray(order.items) && order.items.length > 0
    ? order.items.reduce((sum, it) => sum + (Number(it.price || 0) * Number(it.quantity || 1)), 0)
    : Number(order.totalAmount || 0);
  const totalAmount = scopedItemsTotal;

  // Outer Border (4x6 thermal standard margin)
  doc.lineWidth(1.5).rect(10, 10, 268, 412).stroke('#000000');

  // Header Brand
  doc.fillColor('#000000').fontSize(13).font('Helvetica-Bold').text('MSHOPPY LOGISTICS', 18, 18);
  doc.fontSize(8).font('Helvetica').text('Express Surface Delivery', 18, 33);

  // COD / Prepaid Badge
  const badgeText = isCod ? `COD: Rs. ${totalAmount.toLocaleString('en-IN')}` : 'PREPAID';
  doc.rect(170, 16, 100, 22).fillAndStroke('#000000', '#000000');
  doc.fillColor('#FFFFFF').fontSize(8.5).font('Helvetica-Bold').text(badgeText, 172, 22, { width: 96, align: 'center' });

  // Divider
  doc.moveTo(10, 48).lineTo(278, 48).lineWidth(1).stroke('#000000');

  // Routing & Courier Info
  doc.fillColor('#000000').fontSize(8.5).font('Helvetica-Bold').text(`COURIER: ${courierName.toUpperCase()}`, 18, 55);
  doc.fontSize(10.5).font('Helvetica-Bold').text(`AWB: ${awbNumber}`, 18, 67);

  // Real scannable Code128 Barcode Box (with text fallback if buffer is null)
  if (barcodePngBuffer) {
    doc.rect(18, 81, 252, 44).fillAndStroke('#FFFFFF', '#000000');
    doc.image(barcodePngBuffer, 24, 84, { fit: [240, 38], align: 'center', valign: 'center' });
  } else {
    doc.rect(18, 83, 252, 40).fill('#000000');
    doc.fillColor('#FFFFFF').fontSize(10).font('Courier-Bold').text(`*${awbNumber}*`, 18, 98, { width: 252, align: 'center' });
  }

  // Divider
  doc.moveTo(10, 129).lineTo(278, 129).lineWidth(1).stroke('#000000');

  // Ship To Section (Customer)
  doc.fillColor('#000000').fontSize(8).font('Helvetica-Bold').text('SHIP TO (DELIVERY ADDRESS):', 18, 137);
  doc.fontSize(9.5).font('Helvetica-Bold').text(customerName, 18, 148);
  doc.fontSize(7.5).font('Helvetica').text(`Phone: ${customerPhone} (Masked)`, 18, 160);
  doc.fontSize(7.5).font('Helvetica-Bold').text(`Virtual Helpline: ${virtualHelpline}`, 18, 170);
  doc.fontSize(7.5).font('Helvetica').text(customerAddress, 18, 181, { width: 250 });

  // Divider
  doc.moveTo(10, 226).lineTo(278, 226).lineWidth(0.5).stroke('#777777');

  // Return to Origin / Seller Section
  doc.fillColor('#000000').fontSize(8).font('Helvetica-Bold').text('RETURN TO (SELLER RTO HUB):', 18, 234);
  doc.fontSize(9).font('Helvetica-Bold').text(primarySupplierName, 18, 246);
  doc.fontSize(8).font('Helvetica').text(`GSTIN: ${supplierGstin}`, 18, 258);
  doc.fontSize(7.5).font('Helvetica').text(supplierAddress, 18, 270, { width: 250 });
  doc.fontSize(7.5).font('Helvetica').text(`Phone: ${supplierPhone}`, 18, 294);

  // Divider
  doc.moveTo(10, 310).lineTo(278, 310).lineWidth(1).stroke('#000000');

  // Item summary
  doc.fontSize(8).font('Helvetica-Bold').text(`ORDER #${order.id.slice(0, 12).toUpperCase()}`, 18, 318);
  const firstItem = order.items?.[0];
  const itemTitle = firstItem?.product?.title || 'E-Commerce Retail Item';
  doc.fontSize(7.5).font('Helvetica').text(`${itemTitle.slice(0, 42)} (Qty: ${firstItem?.quantity || 1})`, 18, 330);
  if (order.items && order.items.length > 1) {
    doc.fontSize(7).font('Helvetica-Bold').text(`+${order.items.length - 1} more items in package`, 18, 342);
  }
  doc.fontSize(7).font('Helvetica-Oblique').text('Package inspected for safe transit. Non-hazardous commercial merchandise.', 18, 356, { width: 250 });

  // Footer
  doc.rect(10, 396, 268, 26).fill('#F3F4F6');
  doc.fillColor('#333333').fontSize(7).font('Helvetica').text('Track at mshoppy.com/track • 24x7 Support: support@mshoppy.com', 14, 405, { width: 260, align: 'center' });
}

/**
 * Generates an official Tax Invoice & Shipping Label PDF stream
 * @param {Object} order - Full order object with items, product, and shipping info
 * @param {Object} supplier - Supplier profile with GSTIN, business name, address
 * @param {string} mode - 'invoice' | 'label'
 * @returns {Promise<PDFDocument>} - Streaming PDFDocument instance
 */
export async function generateOrderPdf(order, supplier = {}, mode = 'invoice') {
  const isInvoice = mode === 'invoice';

  // A4 size for Invoice, 4x6 inch (288 x 432 pt) for Thermal Shipping Label
  const doc = new PDFDocument({
    size: isInvoice ? 'A4' : [288, 432],
    margin: isInvoice ? 36 : 14,
    info: {
      Title: `${isInvoice ? 'Tax Invoice' : 'Shipping Label'} - ${order.id}`,
      Author: 'MShoppy Social Commerce',
      Subject: 'Order Fulfillment Document',
    },
  });

  if (!isInvoice) {
    const { shipping } = ensureOrderAwb(order);
    const awbNumber = shipping.awb || shipping.trackingNumber || `DEL-${String(order.id || 'ORDER').slice(0, 8).toUpperCase()}`;
    const barcodePngBuffer = await safeGenerateCode128Png(awbNumber);
    drawThermalShippingLabelPage(doc, order, supplier, barcodePngBuffer);
    doc.end();
    return doc;
  }

  // ==========================================
  // MODE: FULL A4 TAX INVOICE
  // ==========================================
  const primarySupplierName = supplier?.storeName || supplier?.businessName || supplier?.fullName;
  const supplierAddress = supplier?.warehouseAddress || supplier?.pickupAddress || supplier?.address;
  const supplierPhone = supplier?.warehousePhone || supplier?.phone || '';
  if (!primarySupplierName || !supplierAddress) {
    throw Object.assign(new Error('Supplier legal name and registered address are required'), { statusCode: 422 });
  }

  const { shipping } = ensureOrderAwb(order);
  const tax = buildInvoiceTaxDetails(order.items, supplier, shipping);
  const currency = (paise) => (paise / 100).toFixed(2);

  const customerName = shipping.fullName || shipping.name || order.user?.fullName || order.user?.name || 'Valued Customer';
  const rawCustomerPhone = shipping.phone || order.user?.phone || '';
  const customerPhone = maskPhoneNumber(rawCustomerPhone);
  const virtualHelpline = getVirtualPilotNumber();
  const customerAddress = [
    shipping.addressLine1 || shipping.street || shipping.address || shipping.details,
    shipping.addressLine2,
    shipping.city,
    shipping.state,
    shipping.pincode || shipping.pin,
  ].filter(Boolean).join(', ') || 'Address on file';

  const courierName = shipping.courierPartner || shipping.courier || 'Delhivery Express';
  const awbNumber = shipping.awb || shipping.trackingNumber || `DEL-${order.id.slice(0, 8).toUpperCase()}`;
  // Top Brand Bar
  doc.rect(36, 36, 523, 40).fill('#B7004D');
  doc.fillColor('#FFFFFF').fontSize(16).font('Helvetica-Bold').text('MSHOPPY SOCIAL COMMERCE', 48, 44);
  doc.fontSize(9).font('Helvetica').text('GST TAX INVOICE', 48, 62);
  doc.fontSize(9).font('Helvetica-Bold').text('ORIGINAL FOR RECIPIENT', 400, 52, { width: 145, align: 'right' });

  // Invoice Meta Information Box
  doc.fillColor('#1E293B').fontSize(9).font('Helvetica-Bold').text('INVOICE DETAILS', 36, 92);
  doc.font('Helvetica').fontSize(8.5);
  doc.text(`Invoice No: MSH-INV-${order.id.slice(0, 8).toUpperCase()}`, 36, 106);
  doc.text(`Invoice Date: ${new Date(order.createdAt).toLocaleDateString('en-IN')}`, 36, 118);
  doc.text(`Order ID: #${order.id.toUpperCase()}`, 36, 130);
  doc.text(`Payment Mode: ${order.paymentMethod || 'COD'}`, 36, 142);

  doc.fontSize(9).font('Helvetica-Bold').text('LOGISTICS & SHIPMENT', 320, 92);
  doc.font('Helvetica').fontSize(8.5);
  doc.text(`Courier Partner: ${courierName}`, 320, 106);
  doc.text(`AWB Tracking No: ${awbNumber}`, 320, 118);
  doc.text(`Place of Supply: ${shipping.state} (${tax.placeOfSupply})`, 320, 130);
  doc.text(`Reverse Charge (RCM): No`, 320, 142);

  // Horizontal Line
  doc.moveTo(36, 160).lineTo(559, 160).lineWidth(1).stroke('#CBD5E1');

  // Supplier vs Customer Columns
  doc.fillColor('#0F172A').fontSize(9.5).font('Helvetica-Bold').text('SOLD BY / SUPPLIER:', 36, 172);
  doc.font('Helvetica-Bold').fontSize(9).text(primarySupplierName, 36, 186);
  doc.font('Helvetica').fontSize(8);
  doc.text(`GSTIN: ${tax.gstin}`, 36, 198);
  doc.text(`Address: ${supplierAddress}`, 36, 210, { width: 240 });
  doc.text(`Support Contact: ${supplierPhone}`, 36, 234);

  // Customer
  doc.fillColor('#0F172A').fontSize(9.5).font('Helvetica-Bold').text('BILL TO & SHIP TO:', 320, 172);
  doc.font('Helvetica-Bold').fontSize(9).text(customerName, 320, 186);
  doc.font('Helvetica').fontSize(8);
  doc.text(`Phone: ${customerPhone} (Protected)`, 320, 198);
  doc.text(`Delivery Bridge: ${virtualHelpline}`, 320, 209);
  doc.text(`Address: ${customerAddress}`, 320, 220, { width: 240 });

  // Table Header
  doc.rect(36, 260, 523, 22).fill('#F1F5F9');
  doc.fillColor('#0F172A').fontSize(8).font('Helvetica-Bold');
  doc.text('#', 44, 267);
  doc.text('ITEM DESCRIPTION', 64, 267);
  doc.text('HSN', 270, 267);
  doc.text('QTY', 320, 267);
  doc.text('RATE (INR)', 360, 267);
  doc.text('GST %', 430, 267);
  doc.text('TOTAL (INR)', 485, 267, { width: 66, align: 'right' });

  // Table Rows
  let y = 290;
  tax.lines.forEach((line, index) => {
    if (y > 690) {
      doc.addPage();
      y = 48;
    }
    doc.fillColor('#334155').font('Helvetica').fontSize(8);
    doc.text(String(index + 1), 44, y);
    doc.text(String(line.title || 'Product').slice(0, 50), 64, y, { width: 195 });
    doc.text(line.hsn, 270, y);
    doc.text(String(line.quantity), 320, y);
    doc.text(line.unitPrice.toFixed(2), 360, y);
    doc.text(`${line.rate}%`, 430, y);
    doc.text(currency(line.total), 485, y, { width: 66, align: 'right' });
    y += 24;
  });
  if (y > 640) {
    doc.addPage();
    y = 48;
  }

  // Divider Line
  doc.moveTo(36, y + 4).lineTo(559, y + 4).lineWidth(0.5).stroke('#CBD5E1');
  y += 14;

  // Tax Summary Box
  doc.rect(310, y, 249, 105).fill('#F8FAFC').stroke('#E2E8F0');
  doc.fillColor('#0F172A').fontSize(8.5).font('Helvetica');

  const taxSummary = tax.interstate
    ? [['Taxable value', tax.taxable], ['IGST', tax.igst]]
    : [['Taxable value', tax.taxable], ['CGST', tax.cgst], ['SGST/UTGST', tax.sgst]];
  taxSummary.forEach(([label, amount], index) => {
    doc.text(label, 324, y + 10 + 16 * index);
    doc.text(`Rs. ${currency(amount)}`, 460, y + 10 + 16 * index, { width: 90, align: 'right' });
  });

  doc.moveTo(320, y + 74).lineTo(550, y + 74).lineWidth(1).stroke('#CBD5E1');

  doc.fontSize(10).font('Helvetica-Bold');
  doc.text('Grand Total', 324, y + 84);
  doc.text(`Rs. ${currency(tax.total)}`, 440, y + 84, { width: 110, align: 'right' });
  doc.fillColor('#64748B').fontSize(8).font('Helvetica')
    .text(`Issued by ${primarySupplierName}`, 36, y + 16, { width: 250 });

  doc.end();
  return doc;
}

/**
 * Generates a single 4x6 Thermal Shipping Label PDF as a Buffer
 * @param {Object} order - Full order object
 * @param {Object} supplier - Supplier profile
 * @returns {Promise<Buffer>}
 */
export async function generateShippingLabelPdf(order, supplier = {}) {
  const { shipping } = ensureOrderAwb(order);
  const awbNumber = shipping.awb || shipping.trackingNumber || `DEL-${String(order.id || 'ORDER').slice(0, 8).toUpperCase()}`;
  const barcodePngBuffer = await safeGenerateCode128Png(awbNumber);

  const doc = new PDFDocument({
    size: [288, 432],
    margin: 14,
    info: {
      Title: `Shipping Label - ${order.id}`,
      Author: 'MShoppy Social Commerce',
      Subject: 'Order Fulfillment Document',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);
  drawThermalShippingLabelPage(doc, order, supplier, barcodePngBuffer);
  doc.end();
  return bufferPromise;
}

/**
 * Generates a single consolidated Multi-Page 4x6 Thermal Shipping Label PDF for Batch Printing
 * Each order is printed on its own 4x6 inch (288 x 432 pt) page
 * @param {Array<Object>} orders - Array of full order objects
 * @param {Object} supplier - Supplier profile
 * @returns {Promise<PDFDocument>} - Streaming PDFDocument instance
 */
export async function generateBatchShippingLabelsPdf(orders = [], supplier = {}) {
  const barcodeBuffers = await Promise.all(
    orders.map((order) => {
      const { shipping } = ensureOrderAwb(order);
      const awbNumber = shipping.awb || shipping.trackingNumber || `DEL-${String(order.id || 'ORDER').slice(0, 8).toUpperCase()}`;
      return safeGenerateCode128Png(awbNumber);
    })
  );

  const doc = new PDFDocument({
    size: [288, 432],
    margin: 14,
    info: {
      Title: `Batch Shipping Labels - ${orders.length} Orders`,
      Author: 'MShoppy Social Commerce',
      Subject: 'Consolidated Warehouse 4x6 Thermal Shipping Labels',
    },
  });

  orders.forEach((order, index) => {
    if (index > 0) {
      doc.addPage({ size: [288, 432], margin: 14 });
    }
    drawThermalShippingLabelPage(doc, order, supplier, barcodeBuffers[index]);
  });

  doc.end();
  return doc;
}

/**
 * Generates an A4 Packing Slip PDF buffer with a real bwip-js Code128 barcode
 * @param {Object} order - Full order object with items, user, and shipping info
 * @param {Object} supplier - Supplier profile
 * @returns {Promise<Buffer>}
 */
export async function generatePackingSlipPdf(order, supplier = {}) {
  const primarySupplierName = supplier?.storeName || supplier?.businessName || supplier?.tradeName || supplier?.fullName || supplier?.name || 'Supplier';
  const { shipping } = ensureOrderAwb(order);

  const orderId = String(order.id || 'ORDER');
  const awbNumber = shipping.awb || shipping.trackingNumber || orderId;
  const barcodePngBuffer = await safeGenerateCode128Png(awbNumber);

  const orderDate = order.createdAt
    ? new Date(order.createdAt).toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN');
  const paymentMethod = String(order.paymentMethod || 'COD').toUpperCase();
  const paymentType = paymentMethod === 'COD' ? 'COD' : 'PREPAID';
  const items = Array.isArray(order.items) ? order.items : [];
  const computedTotal = items.length > 0
    ? items.reduce((sum, it) => sum + (Number(it.price ?? it.unitPrice ?? 0) * Number(it.quantity || 1)), 0)
    : Number(order.totalAmount || 0);
  const totalAmount = computedTotal;

  const customerName = shipping.fullName || shipping.name || order.user?.fullName || order.user?.name || 'Valued Customer';
  const rawCustomerPhone = shipping.phone || order.user?.phone || '';
  const customerPhone = maskPhoneNumber(rawCustomerPhone);
  const addressParts = [
    shipping.addressLine1 || shipping.street || shipping.address || shipping.details,
    shipping.addressLine2,
    shipping.city,
    shipping.state,
    shipping.pincode || shipping.pin,
  ].filter(Boolean);
  const fullDeliveryAddress = addressParts.join(', ') || 'Address on file';

  const doc = new PDFDocument({
    size: 'A4',
    margin: 36,
    info: {
      Title: `Packing Slip - ${orderId}`,
      Author: 'MShoppy Social Commerce',
      Subject: 'Order Packing Slip',
    },
  });

  const bufferPromise = collectPdfBuffer(doc);

  // Header
  doc.rect(36, 36, 523, 42).fill('#0F172A');
  doc.fillColor('#FFFFFF').fontSize(16).font('Helvetica-Bold').text('PACKING SLIP', 48, 45);
  doc.fontSize(9.5).font('Helvetica').text(`Seller: ${primarySupplierName}`, 48, 63);
  doc.fontSize(9).font('Helvetica-Bold').text(paymentType, 430, 52, { width: 115, align: 'right' });

  // Barcode Section
  if (barcodePngBuffer) {
    doc.rect(36, 90, 250, 58).fillAndStroke('#FFFFFF', '#CBD5E1');
    doc.image(barcodePngBuffer, 46, 95, { fit: [230, 48], align: 'center', valign: 'center' });
  } else {
    doc.rect(36, 90, 250, 58).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc.fillColor('#0F172A').fontSize(11).font('Courier-Bold').text(`*${awbNumber}*`, 46, 114, { width: 230, align: 'center' });
  }

  // Order Metadata
  doc.fillColor('#0F172A').fontSize(9.5).font('Helvetica-Bold').text('ORDER DETAILS', 310, 92);
  doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
  doc.text(`Order ID: #${orderId.toUpperCase()}`, 310, 108);
  doc.text(`Order Date: ${orderDate}`, 310, 121);
  doc.text(`Payment Type: ${paymentType}`, 310, 134);
  doc.font('Helvetica-Bold').fillColor('#0F172A').text(`Total Amount: Rs. ${totalAmount.toLocaleString('en-IN')}`, 310, 147);

  // Divider
  doc.moveTo(36, 166).lineTo(559, 166).lineWidth(1).stroke('#CBD5E1');

  // Ship To Section
  doc.fillColor('#0F172A').fontSize(10).font('Helvetica-Bold').text('SHIP TO:', 36, 178);
  doc.fontSize(9.5).font('Helvetica-Bold').text(customerName, 36, 194);
  doc.fontSize(8.5).font('Helvetica').fillColor('#334155');
  doc.text(`Phone: ${customerPhone}`, 36, 208);
  doc.text(`Address: ${fullDeliveryAddress}`, 36, 221, { width: 523 });

  // Items Table Header
  const tableTop = 264;
  doc.rect(36, tableTop, 523, 22).fill('#F1F5F9');
  doc.fillColor('#0F172A').fontSize(8.5).font('Helvetica-Bold');
  doc.text('#', 44, tableTop + 7);
  doc.text('PRODUCT NAME', 66, tableTop + 7);
  doc.text('SKU / BARCODE', 300, tableTop + 7);
  doc.text('QTY', 425, tableTop + 7);
  doc.text('UNIT PRICE', 475, tableTop + 7, { width: 76, align: 'right' });

  // Items Rows
  let y = tableTop + 30;
  items.forEach((item, index) => {
    if (y > 740) {
      doc.addPage();
      y = 48;
    }
    const productName = String(item.product?.title || item.title || 'Product').slice(0, 55);
    const skuOrBarcode = String(item.product?.sku || item.sku || item.product?.barcode || item.barcode || 'N/A');
    const qty = Number(item.quantity || 1);
    const unitPrice = Number(item.price ?? item.unitPrice ?? 0);

    doc.fillColor('#334155').font('Helvetica').fontSize(8.5);
    doc.text(String(index + 1), 44, y);
    doc.text(productName, 66, y, { width: 225 });
    doc.text(skuOrBarcode, 300, y, { width: 115 });
    doc.text(String(qty), 425, y);
    doc.text(`Rs. ${unitPrice.toLocaleString('en-IN')}`, 475, y, { width: 76, align: 'right' });
    y += 24;
  });

  doc.moveTo(36, y + 4).lineTo(559, y + 4).lineWidth(0.5).stroke('#CBD5E1');
  doc.fillColor('#64748B').fontSize(8).font('Helvetica')
    .text(`Packed by ${primarySupplierName} • Thank you for shopping with MShoppy`, 36, y + 16, { width: 523, align: 'center' });

  doc.end();
  return bufferPromise;
}
