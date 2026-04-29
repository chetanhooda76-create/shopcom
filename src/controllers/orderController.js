import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { Cart } from '../models/index.js';
import { createNotification } from '../services/notificationService.js';
import { io } from '../server.js';

export const createOrder = async (req, res) => {
  try {
    const { items, shippingAddress, paymentMethod, couponCode, discountAmount, guestInfo, isGuest } = req.body;

    // Validate stock
    for (const item of items) {
      const product = await Product.findById(item.product);
      if (!product || !product.isActive) {
        return res.status(400).json({ success: false, message: `Product not available: ${item.name}` });
      }
      if (product.stock < item.quantity) {
        return res.status(400).json({ success: false, message: `Insufficient stock for: ${product.name}` });
      }
    }

    const subtotal = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    const shippingCost = subtotal > 999 ? 0 : 99;
    const tax = Math.round(subtotal * 0.18);
    const totalAmount = subtotal + shippingCost + tax - (discountAmount || 0);

    const estimatedDelivery = new Date();
    estimatedDelivery.setDate(estimatedDelivery.getDate() + 5);

    const orderData = {
      items,
      shippingAddress,
      paymentMethod,
      couponCode,
      discountAmount: discountAmount || 0,
      subtotal,
      shippingCost,
      tax,
      totalAmount,
      estimatedDelivery,
      trackingEvents: [{ status: 'pending', message: 'Order placed successfully', location: 'Online' }]
    };

    if (isGuest || req.user?.isGuest) {
      orderData.isGuest = true;
      orderData.guestInfo = guestInfo;
    } else {
      orderData.user = req.user._id;
    }

    const order = await Order.create(orderData);

    // Decrease stock
    for (const item of items) {
      await Product.findByIdAndUpdate(item.product, {
        $inc: { stock: -item.quantity, salesCount: item.quantity }
      });
    }

    // Clear cart
    if (req.user && !req.user.isGuest) {
      await Cart.findOneAndUpdate({ user: req.user._id }, { items: [], couponCode: null, discountAmount: 0 });
      await createNotification(req.user._id, {
        type: 'order',
        title: 'Order Placed!',
        message: `Your order #${order.orderNumber} has been placed successfully.`,
        link: `/orders/${order._id}`,
        data: { orderId: order._id, orderNumber: order.orderNumber }
      });
    }

    res.status(201).json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getOrders = async (req, res) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const query = { user: req.user._id };
    if (status) query.status = status;

    const [orders, total] = await Promise.all([
      Order.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(+limit).populate('items.product', 'name images'),
      Order.countDocuments(query)
    ]);

    res.json({ success: true, orders, pagination: { page: +page, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getOrder = async (req, res) => {
  try {
    const query = { _id: req.params.id };
    if (req.user && !req.user.isGuest) query.user = req.user._id;

    const order = await Order.findOne(query).populate('items.product', 'name images price');
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const cancelOrder = async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    if (!['pending', 'confirmed'].includes(order.status)) {
      return res.status(400).json({ success: false, message: 'Order cannot be cancelled at this stage' });
    }

    order.status = 'cancelled';
    order.cancelledAt = new Date();
    order.cancelReason = req.body.reason || 'Cancelled by user';
    order.trackingEvents.push({
      status: 'cancelled',
      message: 'Order cancelled',
      location: 'System'
    });
    await order.save();

    // Restore stock
    for (const item of order.items) {
      await Product.findByIdAndUpdate(item.product, {
        $inc: { stock: item.quantity, salesCount: -item.quantity }
      });
    }

    io.to(`order_${order._id}`).emit('orderUpdate', { orderId: order._id, status: 'cancelled' });
    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const requestReturn = async (req, res) => {
  try {
    const { itemId, reason } = req.body;
    const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (order.status !== 'delivered') return res.status(400).json({ success: false, message: 'Order not delivered' });

    const item = order.items.id(itemId);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });
    if (item.returned) return res.status(400).json({ success: false, message: 'Already returned' });

    item.returnStatus = 'requested';
    item.returnReason = reason;
    item.returnRequestedAt = new Date();
    order.status = 'return_requested';
    order.trackingEvents.push({ status: 'return_requested', message: 'Return requested', location: 'System' });
    await order.save();

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin
export const getAllOrders = async (req, res) => {
  try {
    const { page = 1, limit = 20, status, search } = req.query;
    const query = {};
    if (status) query.status = status;
    if (search) query.orderNumber = { $regex: search, $options: 'i' };

    const [orders, total] = await Promise.all([
      Order.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(+limit)
        .populate('user', 'name email').populate('items.product', 'name'),
      Order.countDocuments(query)
    ]);

    res.json({ success: true, orders, pagination: { page: +page, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateOrderStatus = async (req, res) => {
  try {
    const { status, message, location } = req.body;
    const order = await Order.findById(req.params.id).populate('user');
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    order.status = status;
    order.trackingEvents.push({
      status,
      message: message || `Order ${status}`,
      location: location || 'Warehouse'
    });

    if (status === 'delivered') {
      order.deliveredAt = new Date();
      order.paymentStatus = 'paid';
      if (order.user) {
        await createNotification(order.user._id, {
          type: 'order',
          title: 'Order Delivered!',
          message: `Your order #${order.orderNumber} has been delivered.`,
          link: `/orders/${order._id}`
        });
      }
    }

    await order.save();

    // Real-time update via socket
    io.to(`order_${order._id}`).emit('orderUpdate', {
      orderId: order._id,
      status,
      trackingEvents: order.trackingEvents
    });

    if (order.user) {
      io.to(`user_${order.user._id}`).emit('notification', {
        type: 'order',
        message: `Order #${order.orderNumber} is now ${status}`
      });
    }

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
