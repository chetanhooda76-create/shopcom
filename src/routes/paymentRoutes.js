import { Router } from 'express';
import { createRazorpayOrder, verifyPayment, handleWebhook, getPaymentDetails } from '../controllers/paymentController.js';
import { protect, optionalAuth } from '../middleware/auth.js';
const router = Router();
router.post('/create-order', optionalAuth, createRazorpayOrder);
router.post('/verify', optionalAuth, verifyPayment);
router.post('/webhook', handleWebhook);
router.get('/details/:orderId', protect, getPaymentDetails);
export default router;
