// orderRoutes.js
import { Router } from 'express';
import { createOrder, getOrders, getOrder, cancelOrder, requestReturn, getAllOrders, updateOrderStatus } from '../controllers/orderController.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';

const router = Router();
router.post('/', optionalAuth, createOrder);
router.get('/', protect, getOrders);
router.get('/admin/all', protect, adminOnly, getAllOrders);
router.get('/:id', optionalAuth, getOrder);
router.put('/:id/cancel', protect, cancelOrder);
router.post('/:id/return', protect, requestReturn);
router.put('/:id/status', protect, adminOnly, updateOrderStatus);
export default router;
