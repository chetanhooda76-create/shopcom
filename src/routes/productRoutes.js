import { Router } from 'express';
import { getProducts, getProduct, getFeaturedProducts, getBestSellers, getCategories, getRecommendations, createProduct, updateProduct, deleteProduct, getAllProductsAdmin } from '../controllers/productController.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { upload, uploadToCloudinary } from '../config/cloudinary.js';

const router = Router();

router.get('/', getProducts);
router.get('/featured', getFeaturedProducts);
router.get('/best-sellers', getBestSellers);
router.get('/categories', getCategories);
router.get('/recommendations', getRecommendations);
router.get('/admin/all', protect, adminOnly, getAllProductsAdmin);
router.get('/:id', getProduct);

router.post('/', protect, adminOnly, upload.array('images', 6), uploadToCloudinary, createProduct);
router.put('/:id', protect, adminOnly, upload.array('images', 6), uploadToCloudinary, updateProduct);
router.delete('/:id', protect, adminOnly, deleteProduct);

export default router;
