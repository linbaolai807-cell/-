import { Router } from 'express';
import { getDb } from '../db/database.js';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const type = file.fieldname === 'logo' ? 'logos' : 'screenshots';
    const dir = path.join(__dirname, `../../data/uploads/${type}`);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});

const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// GET /api/products - List all products
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const products = db.prepare('SELECT * FROM products ORDER BY createdAt DESC').all();
    const parsed = products.map(p => ({
      ...p,
      tags: JSON.parse(p.tags || '[]'),
      descVariants: JSON.parse(p.descVariants || '[]'),
      screenshotPaths: JSON.parse(p.screenshotPaths || '[]'),
      socialLinks: JSON.parse(p.socialLinks || '{}')
    }));
    res.json({ success: true, data: parsed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/products/:id - Get single product
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ success: false, error: '产品不存在' });
    res.json({
      success: true,
      data: {
        ...product,
        tags: JSON.parse(product.tags || '[]'),
        descVariants: JSON.parse(product.descVariants || '[]'),
        screenshotPaths: JSON.parse(product.screenshotPaths || '[]'),
        socialLinks: JSON.parse(product.socialLinks || '{}')
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/products - Create product
router.post('/', upload.fields([
  { name: 'logo', maxCount: 1 },
  { name: 'screenshots', maxCount: 5 }
]), (req, res) => {
  try {
    const db = getDb();
    const id = uuidv4();
    const {
      name, url, shortDesc, longDesc, category, tags,
      productType, pricingModel, contactEmail, socialLinks
    } = req.body;

    const logoPath = req.files?.logo?.[0]?.filename || '';
    const screenshotPaths = req.files?.screenshots?.map(f => f.filename) || [];

    db.prepare(`
      INSERT INTO products (id, name, url, shortDesc, longDesc, category, tags, productType, pricingModel, logoPath, screenshotPaths, contactEmail, socialLinks)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, name, url, shortDesc || '', longDesc || '',
      category || '', JSON.stringify(tags ? (Array.isArray(tags) ? tags : JSON.parse(tags)) : []),
      productType || 'other', pricingModel || 'free',
      logoPath, JSON.stringify(screenshotPaths),
      contactEmail || '', typeof socialLinks === 'string' ? socialLinks : JSON.stringify(socialLinks || {})
    );

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    res.json({ success: true, data: { ...product, tags: JSON.parse(product.tags), screenshotPaths: JSON.parse(product.screenshotPaths), socialLinks: JSON.parse(product.socialLinks), descVariants: JSON.parse(product.descVariants) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/products/:id - Update product
router.put('/:id', upload.fields([
  { name: 'logo', maxCount: 1 },
  { name: 'screenshots', maxCount: 5 }
]), (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: '产品不存在' });

    const {
      name, url, shortDesc, longDesc, category, tags,
      productType, pricingModel, contactEmail, socialLinks, descVariants
    } = req.body;

    const logoPath = req.files?.logo?.[0]?.filename || existing.logoPath;
    let screenshotPaths = existing.screenshotPaths;
    if (req.files?.screenshots?.length) {
      screenshotPaths = JSON.stringify(req.files.screenshots.map(f => f.filename));
    }

    db.prepare(`
      UPDATE products SET 
        name = ?, url = ?, shortDesc = ?, longDesc = ?, category = ?, tags = ?,
        productType = ?, pricingModel = ?, logoPath = ?, screenshotPaths = ?,
        contactEmail = ?, socialLinks = ?, descVariants = ?, updatedAt = datetime('now')
      WHERE id = ?
    `).run(
      name || existing.name,
      url || existing.url,
      shortDesc !== undefined ? shortDesc : existing.shortDesc,
      longDesc !== undefined ? longDesc : existing.longDesc,
      category || existing.category,
      tags ? JSON.stringify(Array.isArray(tags) ? tags : JSON.parse(tags)) : existing.tags,
      productType || existing.productType,
      pricingModel || existing.pricingModel,
      logoPath,
      screenshotPaths,
      contactEmail !== undefined ? contactEmail : existing.contactEmail,
      socialLinks ? (typeof socialLinks === 'string' ? socialLinks : JSON.stringify(socialLinks)) : existing.socialLinks,
      descVariants ? (typeof descVariants === 'string' ? descVariants : JSON.stringify(descVariants)) : existing.descVariants,
      req.params.id
    );

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    res.json({ success: true, data: { ...product, tags: JSON.parse(product.tags), screenshotPaths: JSON.parse(product.screenshotPaths), socialLinks: JSON.parse(product.socialLinks), descVariants: JSON.parse(product.descVariants) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/products/:id - Delete product
router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ success: false, error: '产品不存在' });

    // Delete associated files
    if (product.logoPath) {
      const logoFile = path.join(__dirname, '../../data/uploads/logos', product.logoPath);
      if (fs.existsSync(logoFile)) fs.unlinkSync(logoFile);
    }
    const screenshots = JSON.parse(product.screenshotPaths || '[]');
    screenshots.forEach(s => {
      const f = path.join(__dirname, '../../data/uploads/screenshots', s);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    });

    db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
