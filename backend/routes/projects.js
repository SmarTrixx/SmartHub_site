import express from 'express';
import { body, validationResult } from 'express-validator';
import Project from '../models/Project.js';
import { auth } from '../middleware/auth.js';
import upload, { uploadFilesToCloudinary } from '../middleware/upload.js';
import { deleteFromCloudinary } from '../utils/cloudinary.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// GET /api/projects — public list with filtering, search, pagination
// ---------------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { tag, search, page = 1, limit = 10 } = req.query;

    const filter = { status: 'published' };

    if (tag) {
      filter.tags = tag;
    }

    if (search) {
      filter.$or = [
        { title:  { $regex: search, $options: 'i' } },
        { desc:   { $regex: search, $options: 'i' } },
        { tags:   { $regex: search, $options: 'i' } },
      ];
    }

    // The compound index { status, featured, createdAt } covers this query so
    // MongoDB never needs an in-memory sort (fixes the 32 MB sort-limit error).
    const [projects, total] = await Promise.all([
      Project.find(filter)
        .sort({ featured: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit * 1),
      Project.countDocuments(filter),
    ]);

    res.json({
      projects,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total,
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    res.status(500).json({ message: 'Error fetching projects' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/projects/:projectId — single project (increments view count)
// ---------------------------------------------------------------------------
router.get('/:projectId', async (req, res) => {
  try {
    const project = await Project.findOne({
      id: req.params.projectId,
      status: 'published',
    });

    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }

    project.viewCount += 1;
    await project.save();

    res.json(project);
  } catch (error) {
    console.error('Error fetching project:', error);
    res.status(500).json({ message: 'Error fetching project' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/projects — create (admin only)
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
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ message: 'At least one image is required' });
      }

      const {
        id, title, desc, fullDescription, challenge, solution,
        client, year, tags, tools, link, status = 'published',
      } = req.body;

      const existing = await Project.findOne({ id });
      if (existing) {
        return res.status(400).json({ message: 'Project ID already exists' });
      }

      // Upload all images to Cloudinary
      console.log(`⬆️  Uploading ${req.files.length} image(s) to Cloudinary…`);
      const uploaded = await uploadFilesToCloudinary(req.files, 'smarthub/projects');
      console.log('✅ Images uploaded to Cloudinary');

      const imagePaths    = uploaded.map((u) => u.url);
      const imagePublicIds = uploaded.map((u) => u.publicId);

      const newProject = new Project({
        id,
        title,
        desc,
        fullDescription,
        challenge,
        solution,
        image:          imagePaths[0],
        imagePublicId:  imagePublicIds[0],
        images:         imagePaths,
        imagePublicIds,
        tags:  typeof tags  === 'string' ? tags.split(',').map((t) => t.trim())  : tags,
        tools: typeof tools === 'string' ? tools.split(',').map((t) => t.trim()) : tools || [],
        client,
        year: parseInt(year),
        link,
        status,
      });

      await newProject.save();

      res.status(201).json({
        message: 'Project created successfully',
        project: newProject,
      });
    } catch (error) {
      console.error('Error creating project:', error);
      res.status(500).json({ message: 'Error creating project', error: error.message });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/projects/:projectId — update (admin only)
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
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const project = await Project.findOne({ id: req.params.projectId });
      if (!project) {
        return res.status(404).json({ message: 'Project not found' });
      }

      const {
        title, desc, fullDescription, challenge, solution,
        client, year, tags, tools, link, status,
      } = req.body;

      if (title)           project.title           = title;
      if (desc)            project.desc            = desc;
      if (fullDescription) project.fullDescription = fullDescription;
      if (challenge)       project.challenge       = challenge;
      if (solution)        project.solution        = solution;
      if (client)          project.client          = client;
      if (year)            project.year            = parseInt(year);
      if (link)            project.link            = link;
      if (status)          project.status          = status;
      if (tags)  project.tags  = typeof tags  === 'string' ? tags.split(',').map((t) => t.trim())  : tags;
      if (tools) project.tools = typeof tools === 'string' ? tools.split(',').map((t) => t.trim()) : tools;

      // Replace images if new ones provided
      if (req.files && req.files.length > 0) {
        // Delete old Cloudinary assets first (non-blocking)
        const oldIds = project.imagePublicIds || [];
        if (oldIds.length > 0) {
          console.log(`🗑️  Deleting ${oldIds.length} old Cloudinary image(s)…`);
          await Promise.all(oldIds.map((pid) => deleteFromCloudinary(pid)));
        }

        console.log(`⬆️  Uploading ${req.files.length} new image(s) to Cloudinary…`);
        const uploaded = await uploadFilesToCloudinary(req.files, 'smarthub/projects');
        console.log('✅ Images updated on Cloudinary');

        project.images         = uploaded.map((u) => u.url);
        project.imagePublicIds = uploaded.map((u) => u.publicId);
        project.image          = project.images[0];
        project.imagePublicId  = project.imagePublicIds[0];
      }

      await project.save();

      res.json({
        message: 'Project updated successfully',
        project,
      });
    } catch (error) {
      console.error('Error updating project:', error);
      res.status(500).json({ message: 'Error updating project', error: error.message });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/projects/:projectId — delete (admin only)
// ---------------------------------------------------------------------------
router.delete('/:projectId', auth, async (req, res) => {
  try {
    const project = await Project.findOneAndDelete({ id: req.params.projectId });

    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }

    // Clean up Cloudinary assets after DB record is removed
    const idsToDelete = project.imagePublicIds || [];
    if (idsToDelete.length > 0) {
      console.log(`🗑️  Deleting ${idsToDelete.length} Cloudinary image(s) for project "${project.id}"…`);
      await Promise.all(idsToDelete.map((pid) => deleteFromCloudinary(pid)));
      console.log('✅ Cloudinary images deleted');
    }

    res.json({
      message: 'Project deleted successfully',
      project,
    });
  } catch (error) {
    console.error('Error deleting project:', error);
    res.status(500).json({ message: 'Error deleting project' });
  }
});

export default router;
