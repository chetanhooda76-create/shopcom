// wishlistRoutes.js
import { Router } from 'express';
import { getWishlist, toggleWishlist } from '../controllers/misc.js';
import { protect } from '../middleware/auth.js';
const r1 = Router();
r1.get('/', protect, getWishlist);
r1.post('/toggle', protect, toggleWishlist);
export { r1 as default };
