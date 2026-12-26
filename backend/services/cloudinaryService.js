/**
 * EDUCATIONAL COMMENT: What and Why
 * What: This service integrates with Cloudinary for managing media assets, such as uploading profile photos and extracting public IDs from URLs for asset deletion.
 * Why: Abstracting Cloudinary logic into a dedicated service allows centralized configuration and reusable methods across the backend, keeping route handlers clean and focused on HTTP concerns.
 */
const cloudinary = require('cloudinary').v2;
const { RequestError } = require('../utils/requestError');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

if (!process.env.CLOUDINARY_CLOUD_NAME) {
  console.log('[cloudinary] CLOUDINARY_CLOUD_NAME not set — Cloudinary media upload disabled');
}

/**
 * Extracts the public_id from a Cloudinary URL.
 * @param {string} url - The Cloudinary image URL.
 * @returns {string|null} - The public_id or null if not found.
 */
const extractPublicId = (url) => {
  if (!url || !url.includes('cloudinary.com')) return null;

  try {

    const parts = url.split('/');
    const uploadIndex = parts.indexOf('upload');
    if (uploadIndex === -1) return null;

    let startIndex = uploadIndex + 1;
    if (
      parts[startIndex].startsWith('v') &&
      !isNaN(parts[startIndex].substring(1))
    ) {
      startIndex++;
    }

    const pathWithExt = parts.slice(startIndex).join('/');

    const lastDotIndex = pathWithExt.lastIndexOf('.');
    return lastDotIndex !== -1
      ? pathWithExt.substring(0, lastDotIndex)
      : pathWithExt;
  } catch (error) {
    console.error('Failed to extract public_id from URL:', error);
    return null;
  }
};

/**
 * Deletes an asset from Cloudinary using its URL.
 * @param {string} url - The Cloudinary image URL.
 * @returns {Promise<any>} - Cloudinary deletion result.
 */
const deleteCloudinaryAsset = async (url) => {
  if (!process.env.CLOUDINARY_CLOUD_NAME) return null;
  const publicId = extractPublicId(url);
  if (!publicId) return null;

  try {
    console.log(`Deleting Cloudinary asset: ${publicId}`);
    return await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error('Cloudinary deletion failed:', error);
    return null;
  }
};

/**
 * Uploads an optimized image buffer to Cloudinary using upload_stream.
 * @param {Buffer} buffer - The optimized image buffer
 * @param {string} folder - Folder name in Cloudinary
 * @param {string} publicId - Specific public ID to use
 * @returns {Promise<any>} - Cloudinary upload result
 */
const uploadImageBuffer = (buffer, folder, publicId) => {
  if (!process.env.CLOUDINARY_CLOUD_NAME) return Promise.reject(new RequestError(503, 'Photos are not set up on this server yet.'));
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        overwrite: true,
      },
      (error, result) => {
        if (error) {
          console.error('Cloudinary stream upload failed:', error);
          return reject(error);
        }
        resolve(result);
      }
    );
    uploadStream.end(buffer);
  });
};
module.exports = {
  cloudinary,
  extractPublicId,
  deleteCloudinaryAsset,
  uploadImageBuffer,
};
