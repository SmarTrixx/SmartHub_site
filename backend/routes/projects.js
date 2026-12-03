import express from 'express';
import { body, validationResult } from 'express-validator';
import Project from '../models/Project.js';
import { auth } from '../middleware/auth.js';
import upload, { uploadFilesToCloudinary } from '../middleware/upload.js';
import { deleteFromCloudinary } from '../utils/cloudinary.js';

const router = express.Router();

// Fields returned to the public list view — omit large text and internal IDs
// that the card UI never renders. Keeps each document small and fast.
const LIST_PROJECTION = {
  id: 1, title: 1, desc: 1, image: 1, images: 1,
  tags: 1, client: 1, year: 1, link: 1,
  featured: 1, viewCount: 1, status: 1, createdAt: 1,
};

// ---------------------------------------------------------------------------
// GET /api/projects
// ---------------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { tag, search, page = 1, limit = 10 } = req.query;
    const filter = { status: 'published' };

    if (tag)    filter.tags = tag;
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { desc:  { $regex: search, $options: 'i' } },
        { tags:  { $regex: search, $options: 'i' } },
      ];
    }

    const [projects, total] = await Promise.all([
      Project.find(filter, LIST_PROJECTION)
        .sort({ featured: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(Number(limit))
        .lean(),                      // plain JS objects — skips mongoose hydration
      Project.countDocuments(filter),
    ]);

    // Cache for 60 s on CDN, stale-while-revalidate for another 300 s
    res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');

    return res.json({
      projects,
      totalPages: Math.ceil(total / limit),
      currentPage: Number(page),
      total,
    });
  } catch (err) {
    console.error('Error fetching projects:', err);
    return res.status(500).json({ message: 'Error fetching projects' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/projects/:projectId
// ---------------------------------------------------------------------------
router.get('/:projectId', async (req, res) => {
  try {
    // Increment viewCount atomically without loading and re-saving the full doc
    const project = await Project.findOneAndUpdate(
      { id: req.params.projectId, status: 'published' },
      { $inc: { viewCount: 1 } },
      { new: true, lean: true }
    );

    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }

    // Individual project pages can be cached a bit longer
    res.set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');

    return res.json(project);
  } catch (err) {
    console.error('Error fetching project:', err);
    return res.status(500).json({ message: 'Error fetching project' });
  }
});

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

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ message: 'At least one image is required' });
      }

      const {
        id, title, desc, fullDescription, challenge, solution,
        client, year, tags, tools, link, status = 'published',
      } = req.body;

      const existing = await Project.findOne({ id });
      if (existing) return res.status(400).json({ message: 'Project ID already exists' });

      console.log(`⬆️  Uploading ${req.files.length} image(s) to Cloudinary…`);
      const uploaded = await uploadFilesToCloudinary(req.files, 'smarthub/projects');
      console.log('✅ Images uploaded to Cloudinary');

      const newProject = new Project({
        id, title, desc, fullDescription, challenge, solution,
        image:          uploaded[0].url,
        imagePublicId:  uploaded[0].publicId,
        images:         uploaded.map((u) => u.url),
        imagePublicIds: uploaded.map((u) => u.publicId),
        tags:  typeof tags  === 'string' ? tags.split(',').map((t) => t.trim())  : tags,
        tools: typeof tools === 'string' ? tools.split(',').map((t) => t.trim()) : tools || [],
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

      if (title)           project.title           = title;
      if (desc)            project.desc            = desc;
      if (fullDescription) project.fullDescription = fullDescription;
      if (challenge)       project.challenge       = challenge;
      if (solution)        project.solution        = solution;
      if (client)          project.client          = client;
      if (year)            project.year            = parseInt(year);
      if (link !== undefined) project.link         = link;
      if (status)          project.status          = status;
      if (tags)  project.tags  = typeof tags  === 'string' ? tags.split(',').map((t) => t.trim())  : tags;
      if (tools) project.tools = typeof tools === 'string' ? tools.split(',').map((t) => t.trim()) : tools;

      if (req.files && req.files.length > 0) {
        const oldIds = project.imagePublicIds || [];
        if (oldIds.length > 0) {
          await Promise.all(oldIds.map((pid) => deleteFromCloudinary(pid)));
        }
        const uploaded = await uploadFilesToCloudinary(req.files, 'smarthub/projects');
        project.images         = uploaded.map((u) => u.url);
        project.imagePublicIds = uploaded.map((u) => u.publicId);
        project.image          = project.images[0];
        project.imagePublicId  = project.imagePublicIds[0];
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

    const idsToDelete = project.imagePublicIds || [];
    if (idsToDelete.length > 0) {
      await Promise.all(idsToDelete.map((pid) => deleteFromCloudinary(pid)));
    }

    return res.json({ message: 'Project deleted successfully', project });
  } catch (err) {
    console.error('Error deleting project:', err);
    return res.status(500).json({ message: 'Error deleting project' });
  }
});

export default router;
