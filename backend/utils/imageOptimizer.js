const sharp = require('sharp');

/** A square WebP picture, small enough for photos of people and teams. */
const optimizeImage = (picture, size = 500) =>
  sharp(picture)
    .rotate() // as the camera was held
    .resize({ width: size, height: size, fit: 'cover', position: sharp.strategy.entropy })
    .webp({ quality: 75 })
    .toBuffer();

module.exports = { optimizeImage };
