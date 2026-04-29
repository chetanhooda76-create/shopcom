import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import { Review } from '../models/index.js';

export const getDashboardStats = async (req, res) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);

    const [
      totalOrders, monthOrders, lastMonthOrders,
      totalRevenue, monthRevenue, lastMonthRevenue,
      totalUsers, monthUsers,
      totalProducts, lowStockProducts,
      pendingOrders, recentOrders
    ] = await Promise.all([
      Order.countDocuments(),
      Order.countDocuments({ createdAt: { $gte: startOfMonth } }),
      Order.countDocuments({ createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth } }),
      Order.aggregate([{ $match: { paymentStatus: 'paid' } }, { $group: { _id: null, total: { $sum: '$totalAmount' } } }]),
      Order.aggregate([{ $match: { paymentStatus: 'paid', createdAt: { $gte: startOfMonth } } }, { $group: { _id: null, total: { $sum: '$totalAmount' } } }]),
      Order.aggregate([{ $match: { paymentStatus: 'paid', createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth } } }, { $group: { _id: null, total: { $sum: '$totalAmount' } } }]),
      User.countDocuments({ isGuest: false }),
      User.countDocuments({ isGuest: false, createdAt: { $gte: startOfMonth } }),
      Product.countDocuments({ isActive: true }),
      Product.countDocuments({ $expr: { $lte: ['$stock', '$lowStockThreshold'] }, isActive: true }),
      Order.countDocuments({ status: 'pending' }),
      Order.find().sort({ createdAt: -1 }).limit(5).populate('user', 'name email').lean()
    ]);

    const monthRev = monthRevenue[0]?.total || 0;
    const lastMonthRev = lastMonthRevenue[0]?.total || 0;

    res.json({
      success: true,
      stats: {
        totalOrders,
        monthOrders,
        ordersGrowth: lastMonthOrders ? ((monthOrders - lastMonthOrders) / lastMonthOrders * 100).toFixed(1) : 0,
        totalRevenue: totalRevenue[0]?.total || 0,
        monthRevenue: monthRev,
        revenueGrowth: lastMonthRev ? ((monthRev - lastMonthRev) / lastMonthRev * 100).toFixed(1) : 0,
        totalUsers,
        monthUsers,
        totalProducts,
        lowStockProducts,
        pendingOrders,
        recentOrders,
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getRevenueChart = async (req, res) => {
  try {
    const { period = 'monthly', year = new Date().getFullYear() } = req.query;

    let groupBy, match;

    if (period === 'daily') {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 30);
      match = { paymentStatus: 'paid', createdAt: { $gte: startDate } };
      groupBy = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } };
    } else {
      match = { paymentStatus: 'paid', createdAt: { $gte: new Date(`${year}-01-01`), $lte: new Date(`${year}-12-31`) } };
      groupBy = { $dateToString: { format: '%Y-%m', date: '$createdAt' } };
    }

    const data = await Order.aggregate([
      { $match: match },
      { $group: { _id: groupBy, revenue: { $sum: '$totalAmount' }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);

    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getCategoryStats = async (req, res) => {
  try {
    const data = await Order.aggregate([
      { $unwind: '$items' },
      { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'product' } },
      { $unwind: '$product' },
      { $group: { _id: '$product.category', revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } }, count: { $sum: '$items.quantity' } } },
      { $sort: { revenue: -1 } }
    ]);

    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getTopProducts = async (req, res) => {
  try {
    const products = await Product.find({ isActive: true })
      .sort({ salesCount: -1 }).limit(10)
      .select('name images price discountPrice salesCount rating stock');
    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAllUsers = async (req, res) => {
  try {
    const { page = 1, limit = 20, search } = req.query;
    const query = { isGuest: false };
    if (search) query.$or = [
      { name: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } }
    ];

    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(+limit),
      User.countDocuments(query)
    ]);

    res.json({ success: true, users, pagination: { page: +page, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateUserStatus = async (req, res) => {
  try {
    const { isActive, role } = req.body;
    const user = await User.findByIdAndUpdate(req.params.id, { isActive, role }, { new: true });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getInventoryReport = async (req, res) => {
  try {
    const products = await Product.find({ isActive: true })
      .select('name category stock lowStockThreshold price sku')
      .sort({ stock: 1 });

    const report = {
      outOfStock: products.filter(p => p.stock === 0),
      lowStock: products.filter(p => p.stock > 0 && p.stock <= p.lowStockThreshold),
      inStock: products.filter(p => p.stock > p.lowStockThreshold),
    };

    res.json({ success: true, report, total: products.length });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
