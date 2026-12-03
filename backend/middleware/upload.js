import multer from 'multer';
import { uploadToCloudinary } from '../utils/cloudinary.js';

// Per-file and total request limits
const MAX_FILE_SIZE_MB = 8;
const MAX_FILES = 10;
const MAX_TOTAL_MB = 50;

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed (jpeg, png, webp, gif)'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_MB * 1024 * 1024,
    files: MAX_FILES,
    fieldSize: MAX_TOTAL_MB * 1024 * 1024,
  },
});

/**
 * Upload multiple multer files to Cloudinary one at a time.
 * Sequential streaming prevents simultaneous large memory allocations
 * that cause failures on memory-capped serverless environments.
 *
 * @param {Express.Multer.File[]} files
 * @param {string} folder - Cloudinary folder, e.g. "smarthub/projects"
 * @returns {Promise<Array<{url: string, publicId: string}>>}
 */
export const uploadFilesToCloudinary = async (files, folder = 'smarthub') => {
  if (!files || files.length === 0) return [];

  const results = [];
  for (const file of files) {
    const result = await uploadToCloudinary(file.buffer, {
      folder,
      resource_type: 'image',
    });
    results.push(result);
  }
  return results;
};

/**
 * Upload a single multer file to Cloudinary.
 *
 * @param {Express.Multer.File} file
 * @param {string} folder
 * @returns {Promise<{url: string, publicId: string}|null>}
 */
export const uploadFileToCloudinary = async (file, folder = 'smarthub') => {
  if (!file) return null;
  return uploadToCloudinary(file.buffer, { folder, resource_type: 'image' });
};

export default upload;
