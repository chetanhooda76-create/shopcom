import Razorpay from 'razorpay';
import crypto from 'crypto';
import Order from '../models/Order.js';
import { createNotification } from '../services/notificationService.js';
import { io } from '../server.js';



const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

export const createRazorpayOrder = async (req, res) => {
  try {
    const { amount, orderId } = req.body;

    const options = {
      amount: Math.round(amount * 100), // paise
      currency: 'INR',
      receipt: `receipt_${orderId}_${Date.now()}`,
      notes: { orderId },
    };

    const razorpayOrder = await razorpay.orders.create(options);

    // Update our order with razorpay order id
    await Order.findByIdAndUpdate(orderId, { razorpayOrderId: razorpayOrder.id });

    res.json({
      success: true,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const verifyPayment = async (req, res) => {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId } = req.body;

    // Signature verification
    const body = razorpayOrderId + '|' + razorpayPaymentId;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest('hex');

    if (expectedSignature !== razorpaySignature) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature' });
    }

    const order = await Order.findByIdAndUpdate(orderId, {
      razorpayPaymentId,
      razorpaySignature,
      paymentStatus: 'paid',
      status: 'confirmed',
      $push: {
        trackingEvents: {
          status: 'confirmed',
          message: 'Payment received, order confirmed',
          location: 'Payment Gateway'
        }
      }
    }, { new: true }).populate('user');

    if (order?.user) {
      await createNotification(order.user._id, {
        type: 'order',
        title: 'Payment Successful!',
        message: `Payment of ₹${order.totalAmount} confirmed for order #${order.orderNumber}`,
        link: `/orders/${order._id}`
      });
    }

    io.to(`order_${order._id}`).emit('orderUpdate', { orderId: order._id, status: 'confirmed' });

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const handleWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const body = req.body;

    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(body)
      .digest('hex');

    if (signature !== expectedSignature) {
      return res.status(400).json({ success: false, message: 'Invalid webhook signature' });
    }

    const event = JSON.parse(body);
    const { event: eventType, payload } = event;

    if (eventType === 'payment.captured') {
      const { order_id, id: paymentId } = payload.payment.entity;
      await Order.findOneAndUpdate(
        { razorpayOrderId: order_id },
        { razorpayPaymentId: paymentId, paymentStatus: 'paid', status: 'confirmed' }
      );
    }

    if (eventType === 'payment.failed') {
      const { order_id } = payload.payment.entity;
      await Order.findOneAndUpdate(
        { razorpayOrderId: order_id },
        { paymentStatus: 'failed' }
      );
    }

    if (eventType === 'refund.created') {
      const { order_id } = payload.refund.entity;
      await Order.findOneAndUpdate(
        { razorpayOrderId: order_id },
        { paymentStatus: 'refunded' }
      );
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPaymentDetails = async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order?.razorpayPaymentId) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }
    const payment = await razorpay.payments.fetch(order.razorpayPaymentId);
    res.json({ success: true, payment });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
