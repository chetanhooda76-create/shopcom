import { v2 as cloudinary } from 'cloudinary';
import multer from 'multer';
import streamifier from 'streamifier';
import dotenv from 'dotenv';
dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Custom multer storage that streams directly into Cloudinary
const cloudinaryStorage = {
  _handleFile(req, file, cb) {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder:         'shopelite/products',
        transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto' }],
        resource_type:  'image',
      },
      (error, result) => {
        if (error) return cb(error);
        cb(null, {
          path:     result.secure_url,
          filename: result.public_id,
          size:     result.bytes,
        });
      }
    );
    streamifier.createReadStream(file.buffer).pipe(uploadStream);
  },
  _removeFile(req, file, cb) {
    if (file.filename) {
      cloudinary.uploader.destroy(file.filename, cb);
    } else {
      cb(null);
    }
  },
};

// Use memoryStorage so the buffer is available for streamifier
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter(req, file, cb) {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  },
});

// After multer puts files in memory, call this to push them to Cloudinary
export async function uploadToCloudinary(req, res, next) {
  if (!req.files || req.files.length === 0) return next();

  try {
    const uploads = req.files.map(
      (file) =>
        new Promise((resolve, reject) => {
          cloudinaryStorage._handleFile(req, file, (err, result) => {
            if (err) reject(err);
            else resolve(result.path); // secure_url
          });
        })
    );
    req.cloudinaryUrls = await Promise.all(uploads);
    next();
  } catch (err) {
    next(err);
  }
}

export default cloudinary;
