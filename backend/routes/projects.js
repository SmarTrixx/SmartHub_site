import express from 'express';
import { body, validationResult } from 'express-validator';
import Project from '../models/Project.js';
import { auth } from '../middleware/auth.js';
import upload, { uploadFilesToCloudinary } from '../middleware/upload.js';
import { deleteFromCloudinary, generateUploadSignature, getPublicIdFromUrl } from '../utils/cloudinary.js';

const router = express.Router();

const LIST_PROJECTION = {
  id: 1, title: 1, desc: 1, image: 1, images: 1,
  tags: 1, client: 1, year: 1, link: 1,
  featured: 1, viewCount: 1, status: 1, createdAt: 1,
};

// ---------------------------------------------------------------------------
// GET /api/projects/sign-upload
// Returns a Cloudinary signed-upload signature so the browser can upload
// images directly to Cloudinary without routing bytes through Vercel.
// ---------------------------------------------------------------------------
router.get('/sign-upload', auth, (req, res) => {
  const folder = req.query.folder || 'smarthub/projects';
  const params = generateUploadSignature(folder);
  return res.json(params);
});

// ---------------------------------------------------------------------------
// GET /api/projects
// ---------------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { tag, search, page = 1, limit = 10 } = req.query;
    const filter = { status: 'published' };

    if (tag)    filter.tags = tag;
    if (search) filter.$or  = [
      { title: { $regex: search, $options: 'i' } },
      { desc:  { $regex: search, $options: 'i' } },
      { tags:  { $regex: search, $options: 'i' } },
    ];

    const [projects, total] = await Promise.all([
      Project.find(filter, LIST_PROJECTION)
        .sort({ featured: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(Number(limit))
        .lean(),
      Project.countDocuments(filter),
    ]);

    // Do NOT cache the list at the CDN layer.
    // A cold-start failure during the s-maxage window would poison the cache
    // and serve "no projects" to every visitor for up to 60 s.
    // The browser may still use its own short-lived cache (no-store prevents that too,
    // but we allow revalidation so back-navigation feels instant).
    res.set('Cache-Control', 'no-store');

    return res.json({
      projects,
      totalPages: Math.ceil(total / limit),
      currentPage: Number(page),
      total,
    });
  } catch (err) {
    console.error('Error fetching projects:', err);
    // Explicitly tell every cache layer not to store errors
    res.set('Cache-Control', 'no-store');
    return res.status(500).json({ message: 'Error fetching projects' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/projects/:projectId
// ---------------------------------------------------------------------------
router.get('/:projectId', async (req, res) => {
  try {
    const project = await Project.findOneAndUpdate(
      { id: req.params.projectId, status: 'published' },
      { $inc: { viewCount: 1 } },
      { new: true, lean: true }
    );
    if (!project) {
      res.set('Cache-Control', 'no-store');
      return res.status(404).json({ message: 'Project not found' });
    }

    // Single project pages are safe to cache — they are immutable until edited
    res.set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
    return res.json(project);
  } catch (err) {
    console.error('Error fetching project:', err);
    res.set('Cache-Control', 'no-store');
    return res.status(500).json({ message: 'Error fetching project' });
  }
});

// ---------------------------------------------------------------------------
// Helpers shared by POST and PUT
// ---------------------------------------------------------------------------

// Parse tags/tools from either a comma string or an array
const parseList = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(s => s.trim()).filter(Boolean);
  return val.split(',').map(s => s.trim()).filter(Boolean);
};

// Accept uploaded files OR pre-uploaded Cloudinary URLs sent as JSON.
// Returns [{ url, publicId }] or null if nothing provided.
const resolveImages = async (files, body) => {
  // Case 1: browser uploaded files directly (small payloads ≤ 4.5 MB)
  if (files && files.length > 0) {
    return uploadFilesToCloudinary(files, 'smarthub/projects');
  }

  // Case 2: browser uploaded to Cloudinary directly and sent us the URLs
  if (body.imageUrls) {
    let urls, publicIds;
    try {
      urls      = JSON.parse(body.imageUrls);
      publicIds = body.imagePublicIds ? JSON.parse(body.imagePublicIds) : urls.map(u => getPublicIdFromUrl(u));
    } catch {
      urls      = Array.isArray(body.imageUrls)      ? body.imageUrls      : [body.imageUrls];
      publicIds = Array.isArray(body.imagePublicIds) ? body.imagePublicIds : [body.imagePublicIds];
    }
    return urls.map((url, i) => ({ url, publicId: publicIds[i] || getPublicIdFromUrl(url) }));
  }

  return null;
};

// ---------------------------------------------------------------------------
// POST /api/projects
// ---------------------------------------------------------------------------
router.post(
  '/',
  auth,
  upload.array('images', 10),
  [
    body('title').notEmpty().withMessage('Title is required'),
    body('desc').notEmpty().withMessage('Short description is required'),
    body('fullDescription').notEmpty().withMessage('Full description is required'),
    body('challenge').notEmpty().withMessage('Challenge is required'),
    body('solution').notEmpty().withMessage('Solution is required'),
    body('client').notEmpty().withMessage('Client name is required'),
    body('year').isInt({ min: 1900 }).withMessage('Valid year is required'),
    body('tags').notEmpty().withMessage('At least one tag is required'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

      const {
        id, title, desc, fullDescription, challenge, solution,
        client, year, tags, tools, link, status = 'published',
      } = req.body;

      const existing = await Project.findOne({ id });
      if (existing) return res.status(400).json({ message: 'Project ID already exists' });

      const uploaded = await resolveImages(req.files, req.body);
      if (!uploaded || uploaded.length === 0) {
        return res.status(400).json({ message: 'At least one image is required' });
      }
      console.log(`✅ ${uploaded.length} image(s) ready for project "${id}"`);

      const newProject = new Project({
        id, title, desc, fullDescription, challenge, solution,
        image:          uploaded[0].url,
        imagePublicId:  uploaded[0].publicId,
        images:         uploaded.map(u => u.url),
        imagePublicIds: uploaded.map(u => u.publicId),
        tags:  parseList(tags),
        tools: parseList(tools),
        client, year: parseInt(year), link, status,
      });

      await newProject.save();
      return res.status(201).json({ message: 'Project created successfully', project: newProject });
    } catch (err) {
      console.error('Error creating project:', err);
      return res.status(500).json({ message: 'Error creating project', error: err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/projects/:projectId
// ---------------------------------------------------------------------------
router.put(
  '/:projectId',
  auth,
  upload.array('images', 10),
  [
    body('title').notEmpty().withMessage('Title is required'),
    body('client').notEmpty().withMessage('Client name is required'),
    body('year').isInt({ min: 1900 }).withMessage('Valid year is required'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

      const project = await Project.findOne({ id: req.params.projectId });
      if (!project) return res.status(404).json({ message: 'Project not found' });

      const { title, desc, fullDescription, challenge, solution, client, year, tags, tools, link, status } = req.body;

      if (title)              project.title           = title;
      if (desc)               project.desc            = desc;
      if (fullDescription)    project.fullDescription = fullDescription;
      if (challenge)          project.challenge       = challenge;
      if (solution)           project.solution        = solution;
      if (client)             project.client          = client;
      if (year)               project.year            = parseInt(year);
      if (link !== undefined) project.link            = link;
      if (status)             project.status          = status;
      if (tags)               project.tags            = parseList(tags);
      if (tools)              project.tools           = parseList(tools);

      const newImages = await resolveImages(req.files, req.body);
      if (newImages && newImages.length > 0) {
        // Delete old Cloudinary assets
        const oldIds = (project.imagePublicIds || []).filter(Boolean);
        if (oldIds.length > 0) {
          await Promise.all(oldIds.map(pid => deleteFromCloudinary(pid)));
        }
        project.images         = newImages.map(u => u.url);
        project.imagePublicIds = newImages.map(u => u.publicId);
        project.image          = project.images[0];
        project.imagePublicId  = project.imagePublicIds[0];
        console.log(`✅ ${newImages.length} image(s) updated for project "${project.id}"`);
      }

      await project.save();
      return res.json({ message: 'Project updated successfully', project });
    } catch (err) {
      console.error('Error updating project:', err);
      return res.status(500).json({ message: 'Error updating project', error: err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/projects/:projectId
// ---------------------------------------------------------------------------
router.delete('/:projectId', auth, async (req, res) => {
  try {
    const project = await Project.findOneAndDelete({ id: req.params.projectId });
    if (!project) return res.status(404).json({ message: 'Project not found' });

    const idsToDelete = (project.imagePublicIds || []).filter(Boolean);
    if (idsToDelete.length > 0) {
      await Promise.all(idsToDelete.map(pid => deleteFromCloudinary(pid)));
    }

    return res.json({ message: 'Project deleted successfully', project });
  } catch (err) {
    console.error('Error deleting project:', err);
    return res.status(500).json({ message: 'Error deleting project' });
  }
});

export default router;
