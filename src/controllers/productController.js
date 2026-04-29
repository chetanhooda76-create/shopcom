import Product from '../models/Product.js';
import cloudinary from '../config/cloudinary.js';

export const getProducts = async (req, res) => {
  try {
    const {
      page = 1, limit = 12, search, category, minPrice, maxPrice,
      sort = 'createdAt', order = 'desc', featured, bestSeller, brand, tags
    } = req.query;

    const query = { isActive: true };

    if (search) query.$text = { $search: search };
    if (category) query.category = category;
    if (featured === 'true') query.isFeatured = true;
    if (bestSeller === 'true') query.isBestSeller = true;
    if (brand) query.brand = brand;
    if (tags) query.tags = { $in: tags.split(',') };
    if (minPrice || maxPrice) {
      query.$or = [
        { discountPrice: { ...(minPrice && { $gte: +minPrice }), ...(maxPrice && { $lte: +maxPrice }) } },
        { price: { ...(minPrice && { $gte: +minPrice }), ...(maxPrice && { $lte: +maxPrice }) } }
      ];
    }

    const sortObj = {};
    if (sort === 'price') {
      sortObj.discountPrice = order === 'asc' ? 1 : -1;
    } else if (sort === 'rating') {
      sortObj.rating = -1;
    } else if (sort === 'popular') {
      sortObj.salesCount = -1;
    } else {
      sortObj[sort] = order === 'asc' ? 1 : -1;
    }

    const skip = (page - 1) * limit;
    const [products, total] = await Promise.all([
      Product.find(query).sort(sortObj).skip(skip).limit(+limit).lean(),
      Product.countDocuments(query)
    ]);

    res.json({
      success: true,
      products,
      pagination: { page: +page, limit: +limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getProduct = async (req, res) => {
  try {
    const product = await Product.findOne({
      $or: [{ _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }, { slug: req.params.id }],
      isActive: true
    }).populate('relatedProducts', 'name images price discountPrice rating slug');

    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    await Product.findByIdAndUpdate(product._id, { $inc: { viewCount: 1 } });
    res.json({ success: true, product });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getFeaturedProducts = async (req, res) => {
  try {
    const products = await Product.find({ isActive: true, isFeatured: true }).limit(8).lean();
    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getBestSellers = async (req, res) => {
  try {
    const products = await Product.find({ isActive: true, isBestSeller: true })
      .sort({ salesCount: -1 }).limit(8).lean();
    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getCategories = async (req, res) => {
  try {
    const categories = await Product.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$category', count: { $sum: 1 }, subcategories: { $addToSet: '$subcategory' } } },
      { $sort: { count: -1 } }
    ]);
    res.json({ success: true, categories });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getRecommendations = async (req, res) => {
  try {
    const { productId, userId } = req.query;
    let baseProduct = null;

    if (productId) baseProduct = await Product.findById(productId);

    const query = { isActive: true };
    if (baseProduct) {
      query.$or = [
        { category: baseProduct.category },
        { tags: { $in: baseProduct.tags } },
        { _id: { $in: baseProduct.relatedProducts } }
      ];
      query._id = { $ne: baseProduct._id };
    }

    const products = await Product.find(query)
      .sort({ salesCount: -1, rating: -1 })
      .limit(8).lean();

    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin Controllers
export const createProduct = async (req, res) => {
  try {
    const rawBody = req.body;
    // Parse tags/specifications if sent as JSON strings
    if (typeof rawBody.tags === 'string') {
      try { rawBody.tags = JSON.parse(rawBody.tags); } catch { rawBody.tags = rawBody.tags.split(',').map(t => t.trim()).filter(Boolean); }
    }
    // Images are URLs uploaded by uploadToCloudinary middleware
    const images = req.cloudinaryUrls || [];
    const product = await Product.create({ ...rawBody, images });
    res.status(201).json({ success: true, product });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateProduct = async (req, res) => {
  try {
    const data = req.body;
    if (typeof data.tags === 'string') {
      try { data.tags = JSON.parse(data.tags); } catch { data.tags = data.tags.split(',').map(t => t.trim()).filter(Boolean); }
    }
    const newImages = req.cloudinaryUrls || [];
    
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    // If client sent a list of kept image URLs, use those; otherwise keep existing
    let keptImages = product.images;
    if (data.images) {
      try { keptImages = typeof data.images === 'string' ? JSON.parse(data.images) : data.images; } catch { keptImages = product.images; }
    }

    if (newImages.length) {
      data.images = [...keptImages, ...newImages];
    } else {
      data.images = keptImages;
    }

    if (data.name) data.slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now();

    const updated = await Product.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
    res.json({ success: true, product: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    // Optionally destroy Cloudinary images (extract public_id from URL)
    for (const imgUrl of product.images) {
      if (typeof imgUrl === 'string' && imgUrl.includes('cloudinary.com')) {
        const parts = imgUrl.split('/');
        const fileWithExt = parts[parts.length - 1];
        const folder = parts[parts.length - 2];
        const publicId = `${folder}/${fileWithExt.split('.')[0]}`;
        try { await cloudinary.uploader.destroy(publicId); } catch (_) {}
      }
    }
    await product.deleteOne();
    res.json({ success: true, message: 'Product deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAllProductsAdmin = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, category } = req.query;
    const query = {};
    if (search) query.$text = { $search: search };
    if (category) query.category = category;

    const [products, total] = await Promise.all([
      Product.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(+limit),
      Product.countDocuments(query)
    ]);

    res.json({ success: true, products, pagination: { page: +page, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
