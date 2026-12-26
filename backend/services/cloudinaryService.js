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

const PLACES = {
  user: { folder: 'zync-profiles', prefix: 'profile' },
  team: { folder: 'zync-teams', prefix: 'team' },
};

/**
 * The name of a photo at Cloudinary, if it was uploaded for this person or team.
 * People can write any address into their profile, also that of somebody else's photo.
 */
const ownPhotoId = (url, kind, id) => {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  if (hostname !== 'res.cloudinary.com') return null;
  const { folder, prefix } = PLACES[kind];
  const [place, file = ''] = decodeURIComponent(pathname).split('/').slice(-2);
  const [name, time, ...more] = file.replace(/\.\w+$/, '').split(`${prefix}_${id}_`);
  return place === folder && name === '' && /^\d+$/.test(time) && !more.length ? `${folder}/${prefix}_${id}_${time}` : null;
};

/** Deletes the old photo of a person (`user`) or a `team`. Other pictures are left alone. */
const deletePhoto = async (url, kind, id) => {
  if (!process.env.CLOUDINARY_CLOUD_NAME) return;
  try {
    const photo = ownPhotoId(url, kind, String(id));
    if (photo) await cloudinary.uploader.destroy(photo);
  } catch (error) {
    console.error('Cloudinary deletion failed:', error);
  }
};

const uploadPhoto = (buffer, kind, id) =>
  uploadImageBuffer(buffer, PLACES[kind].folder, `${PLACES[kind].prefix}_${id}_${Date.now()}`);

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
module.exports = { cloudinary, deletePhoto, uploadPhoto };
