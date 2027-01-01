import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';

// Determine safe upload directory (portable across local development and Vercel serverless)
export const getUploadDir = (subfolder = '') => {
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

  // In serverless environments (e.g. Vercel), /tmp is the only writable directory
  if (isServerless) {
    const tmpDir = path.join(os.tmpdir(), 'uploads', subfolder);
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
      }
      return tmpDir;
    } catch (e) {
      return os.tmpdir();
    }
  }

  // Local development environment
  const localDir = path.resolve('uploads', subfolder);
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    return localDir;
  } catch (err) {
    // Fallback to os.tmpdir if local directory is read-only
    const fallbackTmp = path.join(os.tmpdir(), 'uploads', subfolder);
    try {
      if (!fs.existsSync(fallbackTmp)) {
        fs.mkdirSync(fallbackTmp, { recursive: true });
      }
      return fallbackTmp;
    } catch (e) {
      return os.tmpdir();
    }
  }
};

const MIME_TO_SAFE_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/pdf': '.pdf',
  'text/csv': '.csv',
};

const MIME_TO_ALLOWED_EXTS = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/jpg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'application/pdf': ['.pdf'],
  'text/csv': ['.csv'],
  'video/quicktime': ['.mov'],
  'video/x-msvideo': ['.avi'],
  'video/mpeg': ['.mpeg', '.mpg'],
  'video/3gpp': ['.3gp'],
};

const SPF_MIME_TO_SAFE_EXT = {
  ...MIME_TO_SAFE_EXT,
  'video/quicktime': '.mov',
  'video/x-msvideo': '.avi',
  'video/mpeg': '.mpeg',
  'video/3gpp': '.3gp',
};

function hasMatchingMimeAndExtension(file, allowedMimeTypes) {
  if (!file || !allowedMimeTypes.includes(file.mimetype)) {
    return false;
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = MIME_TO_ALLOWED_EXTS[file.mimetype];
  return Boolean(ext && Array.isArray(allowedExts) && allowedExts.includes(ext));
}

// Storage configuration with dynamic destination resolution (no top-level mkdirSync)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      const dest = getUploadDir();
      cb(null, dest);
    } catch (err) {
      cb(null, os.tmpdir());
    }
  },
  filename: (req, file, cb) => {
    const safeExt = SPF_MIME_TO_SAFE_EXT[file.mimetype];
    if (!safeExt) {
      return cb(new Error('Unsupported file MIME type'));
    }
    const rawExt = path.extname(file.originalname || '');
    const sanitizedName = path.basename(file.originalname || 'file', rawExt).replace(/[^a-zA-Z0-9]/g, '_') || 'file';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${sanitizedName}-${uniqueSuffix}${safeExt}`);
  },
});

// File filter (accept images only)
const fileFilter = (req, file, cb) => {
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
  if (hasMatchingMimeAndExtension(file, allowedMimeTypes)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files (jpeg, png, webp) with matching extensions are allowed!'), false);
  }
};

export const uploadProductMedia = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB per file
    files: 8, // Up to 8 images
  },
});

// Generic Asset Storage for Dropshippers (Images + PDFs + CSVs up to 10MB)
const assetFileFilter = (req, file, cb) => {
  const allowed = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/jpg',
    'image/gif',
    'application/pdf',
    'text/csv',
  ];
  if (hasMatchingMimeAndExtension(file, allowed)) {
    cb(null, true);
  } else {
    cb(new Error('File format not supported or extension mismatches MIME type. Allowed: images, PDF, and CSV.'), false);
  }
};

export const uploadAssetMedia = multer({
  storage,
  fileFilter: assetFileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 1,
  },
});

// Dedicated Avatar Storage (uploads/avatars/)
const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      const dest = getUploadDir('avatars');
      cb(null, dest);
    } catch (err) {
      cb(null, os.tmpdir());
    }
  },
  filename: (req, file, cb) => {
    const safeExt = MIME_TO_SAFE_EXT[file.mimetype];
    if (!safeExt) {
      return cb(new Error('Unsupported avatar MIME type'));
    }
    const uniqueSuffix = `avatar-${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}${safeExt}`);
  },
});

export const uploadAvatar = multer({
  storage: avatarStorage,
  fileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB max for profile avatars
    files: 1,
  },
});

// SPF Claim Unboxing Evidence Storage (Photos + Videos up to 25MB)
const spfProofFileFilter = (req, file, cb) => {
  const allowedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/jpg',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-msvideo',
    'video/mpeg',
    'video/3gpp',
  ];
  if (hasMatchingMimeAndExtension(file, allowedMimeTypes)) {
    cb(null, true);
  } else {
    cb(new Error('Only image (JPG, PNG, WEBP) or video (MP4, MOV, WEBM) proof files with matching extensions are allowed!'), false);
  }
};

export const uploadSpfProofMedia = multer({
  storage,
  fileFilter: spfProofFileFilter,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB per unboxing photo/video
    files: 5,
  },
});

export default {
  uploadProductMedia,
  uploadAvatar,
  uploadSpfProofMedia,
  getUploadDir
};
