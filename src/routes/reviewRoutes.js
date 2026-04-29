// reviewRoutes.js
import { Router } from 'express';
import { getProductReviews, createReview, markHelpful } from '../controllers/misc.js';
import { protect } from '../middleware/auth.js';
const router = Router();
router.get('/product/:productId', getProductReviews);
router.post('/', protect, createReview);
router.post('/:reviewId/helpful', protect, markHelpful);
export default router;
