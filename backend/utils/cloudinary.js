import { v2 as cloudinary } from 'cloudinary';

// Configure Cloudinary from environment variables
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Upload a file buffer to Cloudinary.
 * @param {Buffer} buffer - The file buffer from multer memoryStorage.
 * @param {object} options - Cloudinary upload options (folder, public_id, etc.)
 * @returns {Promise<{url: string, publicId: string}>}
 */
export const uploadToCloudinary = (buffer, options = {}) => {
  return new Promise((resolve, reject) => {
    const uploadOptions = {
      resource_type: 'image',
      ...options,
    };

    const uploadStream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      resolve({ url: result.secure_url, publicId: result.public_id });
    });

    uploadStream.end(buffer);
  });
};

/**
 * Delete an image from Cloudinary by its public ID.
 * Silently ignores errors so a missing asset never breaks a request.
 * @param {string} publicId
 */
export const deleteFromCloudinary = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.warn(`⚠️  Cloudinary delete failed for "${publicId}":`, err.message);
  }
};

/**
 * Extract the Cloudinary public_id from a secure URL.
 * Returns null if the URL is not a Cloudinary URL.
 * Example URL:
 *   https://res.cloudinary.com/<cloud>/image/upload/v123/smarthub/projects/abc123.jpg
 *   → "smarthub/projects/abc123"
 * @param {string} url
 * @returns {string|null}
 */
export const getPublicIdFromUrl = (url) => {
  if (!url || !url.includes('res.cloudinary.com')) return null;
  try {
    // Everything after /upload/v<version>/ (or /upload/) up to the file extension
    const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-z]+$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
};

export default cloudinary;
