import { Router } from 'express';
import { getCart, addToCart, updateCartItem, removeFromCart, clearCart, applyCoupon, removeCoupon, mergeGuestCart } from '../controllers/cartController.js';
import { optionalAuth, protect } from '../middleware/auth.js';

const router = Router();
router.get('/', optionalAuth, getCart);
router.post('/add', optionalAuth, addToCart);
router.put('/item', optionalAuth, updateCartItem);
router.delete('/item/:itemId', optionalAuth, removeFromCart);
router.delete('/clear', optionalAuth, clearCart);
router.post('/coupon', optionalAuth, applyCoupon);
router.delete('/coupon', optionalAuth, removeCoupon);
router.post('/merge', protect, mergeGuestCart);
export default router;
