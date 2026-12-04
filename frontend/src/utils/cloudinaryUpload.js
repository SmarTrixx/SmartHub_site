/*
 * Direct browser-to-Cloudinary upload using a server-generated signature.
 * Image bytes never pass through Vercel, so the 4.5 MB serverless body
 * limit is completely bypassed.
 */

/**
 * Upload a single File directly from the browser to Cloudinary.
 * sigParams comes from GET /api/projects/sign-upload or /api/profile/sign-upload.
 * onProgress is an optional callback receiving (percent: number).
 */
export const uploadFileToCloudinary = (file, sigParams, onProgress) => {
  const { signature, timestamp, folder, apiKey, cloudName, eager } = sigParams;

  const fd = new FormData();
  fd.append('file',      file);
  fd.append('api_key',   apiKey);
  fd.append('timestamp', String(timestamp));
  fd.append('signature', signature);
  fd.append('folder',    folder);
  if (eager) fd.append('eager', eager);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`);

    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const data = JSON.parse(xhr.responseText);
        resolve({ url: data.secure_url, publicId: data.public_id });
      } else {
        let msg = `Cloudinary upload failed (${xhr.status})`;
        try { msg = JSON.parse(xhr.responseText).error.message || msg; } catch (_) {}
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Cloudinary upload'));
    xhr.send(fd);
  });
};

/**
 * Upload multiple files to Cloudinary sequentially.
 * onProgress receives (fileIndex: number, percent: number).
 */
export const uploadFilesToCloudinary = async (files, sigParams, onProgress) => {
  const results = [];
  for (let i = 0; i < files.length; i++) {
    const result = await uploadFileToCloudinary(
      files[i],
      sigParams,
      onProgress ? (pct) => onProgress(i, pct) : undefined
    );
    results.push(result);
  }
  return results;
};
