// notificationRoutes.js
import { Router } from 'express';
import { getNotifications, markNotificationRead } from '../controllers/misc.js';
import { protect } from '../middleware/auth.js';
const r1 = Router();
r1.get('/', protect, getNotifications);
r1.put('/:id/read', protect, markNotificationRead);
export { r1 as default };
