import { v2 as cloudinary } from 'cloudinary';
import crypto from 'crypto';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ---------------------------------------------------------------------------
// Upload a buffer to Cloudinary (server-side, used for small files only)
// ---------------------------------------------------------------------------
export const uploadToCloudinary = (buffer, options = {}) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { resource_type: 'image', ...options },
      (error, result) => {
        if (error) return reject(error);
        resolve({ url: result.secure_url, publicId: result.public_id });
      }
    );
    stream.end(buffer);
  });

// ---------------------------------------------------------------------------
// Generate a signed upload params object for direct browser → Cloudinary uploads.
// The browser uses these params to call the Cloudinary upload API directly,
// so image bytes never pass through Vercel.
// ---------------------------------------------------------------------------
export const generateUploadSignature = (folder = 'smarthub', eager = '') => {
  const timestamp  = Math.round(Date.now() / 1000);
  const paramsToSign = {
    folder,
    timestamp,
    ...(eager ? { eager } : {}),
  };

  // Sort params alphabetically and join as key=value pairs, then sign
  const stringToSign = Object.keys(paramsToSign)
    .sort()
    .map(k => `${k}=${paramsToSign[k]}`)
    .join('&');

  const signature = crypto
    .createHash('sha1')
    .update(stringToSign + process.env.CLOUDINARY_API_SECRET)
    .digest('hex');

  return {
    signature,
    timestamp,
    folder,
    apiKey:    process.env.CLOUDINARY_API_KEY,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    ...(eager ? { eager } : {}),
  };
};

// ---------------------------------------------------------------------------
// Delete a Cloudinary asset by public_id (silent on error)
// ---------------------------------------------------------------------------
export const deleteFromCloudinary = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.warn(`⚠️  Cloudinary delete failed for "${publicId}":`, err.message);
  }
};

// ---------------------------------------------------------------------------
// Extract the public_id from a Cloudinary secure URL
// ---------------------------------------------------------------------------
export const getPublicIdFromUrl = (url) => {
  if (!url || !url.includes('res.cloudinary.com')) return null;
  const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-z]+$/i);
  return match ? match[1] : null;
};

export default cloudinary;
