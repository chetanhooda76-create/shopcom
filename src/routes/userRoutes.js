// userRoutes.js
import { Router } from 'express';
import { protect } from '../middleware/auth.js';
const r = Router();
r.get('/me', protect, (req, res) => res.json({ success: true, user: req.user }));
export default r;
