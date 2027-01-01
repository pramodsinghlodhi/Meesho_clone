import { ShipmentService } from '../../services/logistics/shipment.service.js';
import prisma from '../../config/prisma.js';
import { sendOrderOutForDeliveryEmail } from '../../utils/emailTemplates.js';
import {
  WarehouseOpsError,
  getShipmentPackages,
  splitShipmentIntoPackages,
} from '../../services/logistics/warehouseOps.service.js';

function maskPhoneLast4(value) {
  if (value === undefined || value === null || value === '') return value;
  const str = String(value).trim();
  if (!str) return value;
  const digits = str.replace(/\D/g, '');
  if (digits.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(6, digits.length - 4))}${digits.slice(-4)}`;
}

function maskShippingAddress(addr) {
  if (!addr) return addr;
  let parsed = addr;
  let wasString = false;
  if (typeof addr === 'string') {
    try {
      parsed = JSON.parse(addr);
      wasString = true;
    } catch {
      return addr;
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return addr;
  }
  const masked = { ...parsed };
  if (masked.phone) masked.phone = maskPhoneLast4(masked.phone);
  if (masked.mobile) masked.mobile = maskPhoneLast4(masked.mobile);
  return wasString ? JSON.stringify(masked) : masked;
}

export function sanitizeHubShipment(s) {
  if (!s || typeof s !== 'object') return s;
  const { deliveryOtp, ...safe } = s;
  if (safe.shippingAddressSnapshot) {
    safe.shippingAddressSnapshot = maskShippingAddress(safe.shippingAddressSnapshot);
  }
  if (safe.shippingAddress) {
    safe.shippingAddress = maskShippingAddress(safe.shippingAddress);
  }
  if (safe.order && typeof safe.order === 'object') {
    safe.order = {
      ...safe.order,
      ...(safe.order.shippingAddress !== undefined
        ? { shippingAddress: maskShippingAddress(safe.order.shippingAddress) }
        : {}),
    };
  }
  return safe;
}

export const getShipments = async (req, res) => {
  try {
    const { page = 1, limit = 20, status, search, partnerId, warehouseId } = req.query;
    const pageNumber = Number(page);
    const take = Number(limit);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000 ||
        !Number.isInteger(take) || take < 1 || take > 100) {
      return res.status(400).json({ success: false, message: 'Page must be 1–10,000 and limit must be 1–100' });
    }
    const skip = (pageNumber - 1) * take;

    const where = { isDeleted: false };
    if (status && status !== 'ALL') where.status = status;
    if (partnerId) where.partnerId = partnerId;
    if (warehouseId) where.warehouseId = warehouseId;
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { shipmentNumber: { contains: q, mode: 'insensitive' } },
        { awbNumber: { contains: q, mode: 'insensitive' } },
        { orderId: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [shipments, totalCount] = await Promise.all([
      prisma.logisticsShipment.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          partner: true,
          warehouse: true,
          packages: true,
          items: { include: { product: { select: { id: true, title: true, images: true } } } },
        },
      }),
      prisma.logisticsShipment.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      count: shipments.length,
      pagination: {
        total: totalCount,
        page: pageNumber,
        totalPages: Math.ceil(totalCount / take),
      },
      data: shipments.map(sanitizeHubShipment),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const lookupShipmentByBarcode = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim();
    if (!code) {
      return res.status(400).json({ success: false, message: 'Barcode or tracking code is required.' });
    }

    const shipment = await prisma.logisticsShipment.findFirst({
      where: {
        isDeleted: false,
        OR: [
          { awbNumber: { equals: code, mode: 'insensitive' } },
          { shipmentNumber: { equals: code, mode: 'insensitive' } },
          { orderId: code },
          { packages: { some: { barcode: { equals: code, mode: 'insensitive' } } } },
        ],
      },
      include: {
        order: true,
        warehouse: true,
        packages: true,
        trackingEvents: { orderBy: { eventTime: 'asc' } },
      },
    });

    if (!shipment) {
      return res.status(404).json({ success: false, message: 'No shipment found for scanned barcode.' });
    }

    return res.status(200).json({ success: true, shipment: sanitizeHubShipment(shipment) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getShipmentById = async (req, res) => {
  try {
    const { id } = req.params;
    const shipment = await prisma.logisticsShipment.findUnique({
      where: { id },
      include: {
        partner: true,
        warehouse: true,
        packages: true,
        items: { include: { product: true } },
        trackingEvents: { orderBy: { eventTime: 'asc' } },
        deliveryAttempts: true,
        proofOfDelivery: true,
        documents: true,
      },
    });

    if (!shipment) {
      return res.status(404).json({ success: false, message: 'Shipment not found' });
    }

    return res.status(200).json({ success: true, data: sanitizeHubShipment(shipment) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const createShipment = async (req, res) => {
  try {
    const { orderId, warehouseId, partnerId, shippingMode, packages } = req.body;
    if (!orderId || !warehouseId) {
      return res.status(400).json({ success: false, message: 'orderId and warehouseId are required.' });
    }

    const shipment = await ShipmentService.createShipment({
      orderId,
      warehouseId,
      partnerId,
      shippingMode,
      packages,
    });

    return res.status(201).json({
      success: true,
      message: 'Shipment created successfully!',
      data: shipment,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

export const updateShipmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, location, remarks } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, message: 'Status is required.' });
    }

    if (String(status).toUpperCase() === 'DELIVERED') {
      return res.status(400).json({ success: false, message: 'Record proof of delivery with the recipient OTP.' });
    }

    const updated = await ShipmentService.updateStatus({
      shipmentId: id,
      targetStatus: status,
      location,
      remarks,
      source: 'ADMIN_MANUAL',
    });

    if (String(status).toUpperCase() === 'OUT_FOR_DELIVERY' && updated?.orderId && updated?.deliveryOtp) {
      sendOrderOutForDeliveryEmail({
        orderId: updated.orderId,
        otp: updated.deliveryOtp,
      }).catch((err) => {
        console.warn(`⚠️ [Shipment ${id}] Out-for-delivery OTP email notice:`, err.message);
      });
    }

    return res.status(200).json({
      success: true,
      message: `Status updated to ${status}`,
      data: updated,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

export const getShipmentPackagesController = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await getShipmentPackages(id);
    return res.status(200).json({
      success: true,
      count: result.packages.length,
      shipment: result.shipment,
      items: result.items,
      data: result.packages,
    });
  } catch (error) {
    const code = error instanceof WarehouseOpsError ? error.statusCode : 400;
    return res.status(code).json({ success: false, message: error.message });
  }
};

export const splitShipmentPackagesController = async (req, res) => {
  try {
    const { id } = req.params;
    const { packages } = req.body || {};
    const result = await splitShipmentIntoPackages({ shipmentId: id, packages });
    return res.status(200).json({
      success: true,
      message: `Shipment split into ${result.packages.length} package(s) cleanly.`,
      data: result,
    });
  } catch (error) {
    const code = error instanceof WarehouseOpsError ? error.statusCode : 400;
    return res.status(code).json({ success: false, message: error.message });
  }
};
