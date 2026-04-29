// reviewController.js
import { Review } from '../models/index.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';

export const getProductReviews = async (req, res) => {
  try {
    const { page = 1, limit = 10, sort = 'createdAt' } = req.query;
    const reviews = await Review.find({ product: req.params.productId, isApproved: true })
      .populate('user', 'name avatar')
      .sort({ [sort]: -1 })
      .skip((page - 1) * limit).limit(+limit);

    const total = await Review.countDocuments({ product: req.params.productId, isApproved: true });
    const stats = await Review.aggregate([
      { $match: { product: reviews[0]?.product } },
      { $group: { _id: '$rating', count: { $sum: 1 } } }
    ]);

    res.json({ success: true, reviews, total, stats });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createReview = async (req, res) => {
  try {
    const { productId, rating, title, comment, orderId } = req.body;
    const existing = await Review.findOne({ product: productId, user: req.user._id });
    if (existing) return res.status(400).json({ success: false, message: 'Already reviewed this product' });

    let isVerifiedPurchase = false;
    if (orderId) {
      const order = await Order.findOne({ _id: orderId, user: req.user._id, status: 'delivered' });
      isVerifiedPurchase = !!order;
    }

    const review = await Review.create({
      product: productId, user: req.user._id, order: orderId,
      rating, title, comment, isVerifiedPurchase
    });

    // Update product rating
    const avgData = await Review.aggregate([
      { $match: { product: review.product, isApproved: true } },
      { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
    ]);

    if (avgData[0]) {
      await Product.findByIdAndUpdate(productId, {
        rating: Math.round(avgData[0].avg * 10) / 10,
        reviewCount: avgData[0].count
      });
    }

    await review.populate('user', 'name avatar');
    res.status(201).json({ success: true, review });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markHelpful = async (req, res) => {
  try {
    const review = await Review.findById(req.params.reviewId);
    if (!review) return res.status(404).json({ success: false, message: 'Review not found' });

    const alreadyMarked = review.helpful.includes(req.user._id);
    if (alreadyMarked) {
      review.helpful = review.helpful.filter(id => id.toString() !== req.user._id.toString());
    } else {
      review.helpful.push(req.user._id);
    }
    await review.save();
    res.json({ success: true, helpful: review.helpful.length, marked: !alreadyMarked });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// couponController.js
import { Coupon } from '../models/index.js';

export const getCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find({ isActive: true, $or: [{ validUntil: { $gte: new Date() } }, { validUntil: null }] })
      .select('-usedBy');
    res.json({ success: true, coupons });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.create(req.body);
    res.status(201).json({ success: true, coupon });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!coupon) return res.status(404).json({ success: false, message: 'Coupon not found' });
    res.json({ success: true, coupon });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteCoupon = async (req, res) => {
  try {
    await Coupon.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Coupon deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// wishlistController.js
import { Wishlist } from '../models/index.js';

export const getWishlist = async (req, res) => {
  try {
    const wishlist = await Wishlist.findOne({ user: req.user._id }).populate('products');
    res.json({ success: true, wishlist: wishlist || { products: [] } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleWishlist = async (req, res) => {
  try {
    const { productId } = req.body;
    let wishlist = await Wishlist.findOne({ user: req.user._id });
    if (!wishlist) wishlist = new Wishlist({ user: req.user._id, products: [] });

    const index = wishlist.products.indexOf(productId);
    let added;
    if (index > -1) {
      wishlist.products.splice(index, 1);
      added = false;
    } else {
      wishlist.products.push(productId);
      added = true;
    }

    await wishlist.save();
    res.json({ success: true, added, count: wishlist.products.length });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// notificationController.js
import { Notification } from '../models/index.js';

export const getNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 }).limit(20);
    const unreadCount = await Notification.countDocuments({ user: req.user._id, isRead: false });
    res.json({ success: true, notifications, unreadCount });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    if (req.params.id === 'all') {
      await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true });
    } else {
      await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { isRead: true });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
