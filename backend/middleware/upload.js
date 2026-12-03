import multer from 'multer';
import { uploadToCloudinary } from '../utils/cloudinary.js';

// Always use memory storage — works in both Vercel serverless and local dev.
// Files are uploaded to Cloudinary from the route handler after validation.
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
    fileSize: 10 * 1024 * 1024,       // 10 MB per file
    fieldSize: 10 * 1024 * 1024,      // 10 MB per field (form text)
    fieldNameSize: 100,
  },
});

/**
 * Upload an array of multer file objects to Cloudinary.
 * @param {Express.Multer.File[]} files - Files from req.files (memoryStorage)
 * @param {string} folder - Cloudinary folder path, e.g. "smarthub/projects"
 * @returns {Promise<Array<{url: string, publicId: string}>>}
 */
export const uploadFilesToCloudinary = async (files, folder = 'smarthub') => {
  if (!files || files.length === 0) return [];
  const uploads = files.map((file) =>
    uploadToCloudinary(file.buffer, {
      folder,
      resource_type: 'image',
    })
  );
  return Promise.all(uploads);
};

/**
 * Upload a single multer file object to Cloudinary.
 * @param {Express.Multer.File} file
 * @param {string} folder
 * @returns {Promise<{url: string, publicId: string}|null>}
 */
export const uploadFileToCloudinary = async (file, folder = 'smarthub') => {
  if (!file) return null;
  return uploadToCloudinary(file.buffer, { folder, resource_type: 'image' });
};

export default upload;
