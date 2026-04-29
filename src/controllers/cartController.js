import { Cart } from '../models/index.js';
import Product from '../models/Product.js';
import { Coupon } from '../models/index.js';

const getCartQuery = (req) => {
  if (req.user && !req.user.isGuest) return { user: req.user._id };
  const guestId = req.headers['x-guest-id'] || req.user?.guestId;
  return guestId ? { guestId } : null;
};

export const getCart = async (req, res) => {
  try {
    const query = getCartQuery(req);
    if (!query) return res.json({ success: true, cart: { items: [] } });

    const cart = await Cart.findOne(query).populate('items.product', 'name images price discountPrice stock isActive');
    if (!cart) return res.json({ success: true, cart: { items: [], total: 0 } });

    // Filter out unavailable products
    cart.items = cart.items.filter(item => item.product && item.product.isActive);
    await cart.save();

    res.json({ success: true, cart });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const addToCart = async (req, res) => {
  try {
    const { productId, quantity = 1 } = req.body;
    const query = getCartQuery(req);
    if (!query) return res.status(400).json({ success: false, message: 'No cart identifier' });

    const product = await Product.findById(productId);
    if (!product || !product.isActive) return res.status(404).json({ success: false, message: 'Product not found' });
    if (product.stock < quantity) return res.status(400).json({ success: false, message: 'Insufficient stock' });

    let cart = await Cart.findOne(query);
    if (!cart) {
      cart = new Cart({ ...query, items: [] });
    }

    const existingItem = cart.items.find(i => i.product.toString() === productId);
    if (existingItem) {
      const newQty = existingItem.quantity + quantity;
      if (newQty > product.stock) return res.status(400).json({ success: false, message: 'Exceeds available stock' });
      existingItem.quantity = newQty;
    } else {
      cart.items.push({ product: productId, quantity, price: product.discountPrice || product.price });
    }

    await cart.save();
    await cart.populate('items.product', 'name images price discountPrice stock');
    res.json({ success: true, cart });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateCartItem = async (req, res) => {
  try {
    const { itemId, quantity } = req.body;
    const query = getCartQuery(req);
    const cart = await Cart.findOne(query);
    if (!cart) return res.status(404).json({ success: false, message: 'Cart not found' });

    const item = cart.items.id(itemId);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });

    if (quantity <= 0) {
      cart.items = cart.items.filter(i => i._id.toString() !== itemId);
    } else {
      item.quantity = quantity;
    }

    await cart.save();
    await cart.populate('items.product', 'name images price discountPrice stock');
    res.json({ success: true, cart });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const removeFromCart = async (req, res) => {
  try {
    const query = getCartQuery(req);
    const cart = await Cart.findOne(query);
    if (!cart) return res.status(404).json({ success: false, message: 'Cart not found' });

    cart.items = cart.items.filter(i => i._id.toString() !== req.params.itemId);
    await cart.save();
    await cart.populate('items.product', 'name images price discountPrice stock');
    res.json({ success: true, cart });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const clearCart = async (req, res) => {
  try {
    const query = getCartQuery(req);
    await Cart.findOneAndUpdate(query, { items: [], couponCode: null, discountAmount: 0 });
    res.json({ success: true, message: 'Cart cleared' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const applyCoupon = async (req, res) => {
  try {
    const { code } = req.body;
    const query = getCartQuery(req);
    const cart = await Cart.findOne(query).populate('items.product', 'price discountPrice');
    if (!cart) return res.status(404).json({ success: false, message: 'Cart not found' });

    const coupon = await Coupon.findOne({ code: code.toUpperCase(), isActive: true });
    if (!coupon) return res.status(404).json({ success: false, message: 'Invalid coupon code' });

    if (coupon.validUntil && new Date() > coupon.validUntil) {
      return res.status(400).json({ success: false, message: 'Coupon expired' });
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      return res.status(400).json({ success: false, message: 'Coupon usage limit reached' });
    }

    if (req.user && coupon.usedBy.includes(req.user._id)) {
      return res.status(400).json({ success: false, message: 'Coupon already used' });
    }

    const subtotal = cart.items.reduce((sum, item) => {
      const price = item.product?.discountPrice || item.product?.price || item.price;
      return sum + price * item.quantity;
    }, 0);

    if (subtotal < coupon.minOrderAmount) {
      return res.status(400).json({ success: false, message: `Minimum order amount ₹${coupon.minOrderAmount} required` });
    }

    let discount = coupon.type === 'percentage'
      ? (subtotal * coupon.value) / 100
      : coupon.value;

    if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
    discount = Math.round(discount);

    cart.couponCode = coupon.code;
    cart.discountAmount = discount;
    await cart.save();

    res.json({ success: true, discount, couponCode: coupon.code, message: `₹${discount} discount applied!` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const removeCoupon = async (req, res) => {
  try {
    const query = getCartQuery(req);
    await Cart.findOneAndUpdate(query, { couponCode: null, discountAmount: 0 });
    res.json({ success: true, message: 'Coupon removed' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const mergeGuestCart = async (req, res) => {
  try {
    const { guestId } = req.body;
    if (!guestId || !req.user) return res.json({ success: true });

    const guestCart = await Cart.findOne({ guestId });
    if (!guestCart || guestCart.items.length === 0) return res.json({ success: true });

    let userCart = await Cart.findOne({ user: req.user._id });
    if (!userCart) userCart = new Cart({ user: req.user._id, items: [] });

    for (const guestItem of guestCart.items) {
      const exists = userCart.items.find(i => i.product.toString() === guestItem.product.toString());
      if (exists) {
        exists.quantity += guestItem.quantity;
      } else {
        userCart.items.push(guestItem);
      }
    }

    await userCart.save();
    await guestCart.deleteOne();
    res.json({ success: true, message: 'Cart merged' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
