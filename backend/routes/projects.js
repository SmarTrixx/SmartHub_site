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
// GET /api/projects/admin/:projectId — full document, no status filter (admin)
// Used by the edit form so drafts/archived projects can still be edited.
// ---------------------------------------------------------------------------
router.get('/admin/:projectId', auth, async (req, res) => {
  try {
    const project = await Project.findOne({ id: req.params.projectId }).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });
    return res.json(project);
  } catch (err) {
    console.error('Error fetching project (admin):', err);
    return res.status(500).json({ message: 'Error fetching project' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/projects/analyze-image — AI field autofill (admin)
//
// Priority:
//   1. OpenAI GPT-4o   — if OPENAI_API_KEY is set
//   2. Google Gemini   — if GOOGLE_AI_KEY is set (free tier available)
//
// Returns 503 if neither key is configured.
// ---------------------------------------------------------------------------
router.post('/analyze-image', auth, async (req, res) => {
  const { imageUrl } = req.body;
  if (!imageUrl) return res.status(400).json({ message: 'imageUrl is required' });

  const openaiKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GOOGLE_AI_KEY;

  if (!openaiKey && !geminiKey) {
    return res.status(503).json({
      message: 'AI analysis not configured. Add OPENAI_API_KEY or GOOGLE_AI_KEY to your environment variables.',
    });
  }

  const PROMPT = `You are an expert creative director reviewing a portfolio project image.
Analyse the image carefully and return a JSON object with these exact keys:
{
  "title": "A concise, professional project title (3-6 words)",
  "desc": "A compelling one-sentence summary (max 200 characters)",
  "fullDescription": "2-3 paragraph professional project description covering what was built, the purpose, and the outcome",
  "challenge": "1-2 sentences describing the main challenge or problem this project solved",
  "solution": "1-2 sentences describing the solution or approach taken",
  "tags": ["tag1", "tag2", "tag3"],
  "tools": ["tool1", "tool2"],
  "projectType": "graphic-design | web-development | branding | mobile | other"
}
Base tags on visual style and project type (e.g. Branding, Logo Design, Web Design, UI/UX, Mobile App, Dashboard, Poster, Flyer).
Base tools on what is visibly likely (e.g. Figma, Adobe Illustrator, Photoshop, React).
Return ONLY valid JSON. No markdown, no explanation.`;

  // ── Normalise raw AI text → structured object ───────────────────────────
  const parseAiResponse = (raw) => {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const s = JSON.parse(cleaned);
    return {
      title:           s.title           || '',
      desc:            s.desc            || '',
      fullDescription: s.fullDescription || '',
      challenge:       s.challenge       || '',
      solution:        s.solution        || '',
      tags:            Array.isArray(s.tags)  ? s.tags.join(', ')  : (s.tags  || ''),
      tools:           Array.isArray(s.tools) ? s.tools.join(', ') : (s.tools || ''),
      projectType:     s.projectType     || '',
      provider:        '',   // filled in by caller
    };
  };

  // ── OpenAI GPT-4o ────────────────────────────────────────────────────────
  const analyseWithOpenAI = async () => {
    const { default: OpenAI } = await import('openai');
    const openai = new OpenAI({ apiKey: openaiKey });
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      max_tokens: 800,
      messages: [{
        role: 'user',
        content: [
          { type: 'text',      text: PROMPT },
          { type: 'image_url', image_url: { url: imageUrl, detail: 'high' } },
        ],
      }],
    });
    const result = parseAiResponse(response.choices[0]?.message?.content?.trim() || '');
    result.provider = 'openai';
    return result;
  };

  // ── Google Gemini Flash ──────────────────────────────────────────────────
  // Model names change as Google deprecates versions. We try current names
  // in order and use the first one that succeeds.
  const GEMINI_MODELS = [
    'gemini-2.0-flash',           // current default (2025)
    'gemini-2.0-flash-exp',       // experimental channel
    'gemini-1.5-flash-latest',    // latest 1.5 alias
    'gemini-1.5-flash-002',       // pinned stable 1.5
    'gemini-pro-vision',          // legacy fallback (always available)
  ];

  const analyseWithGemini = async () => {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(geminiKey);

    // Fetch the image once — reused across model attempts
    const imgResponse = await fetch(imageUrl);
    if (!imgResponse.ok) throw new Error(`Failed to fetch image for Gemini (${imgResponse.status})`);
    const arrayBuffer = await imgResponse.arrayBuffer();
    const base64      = Buffer.from(arrayBuffer).toString('base64');
    const mimeType    = imgResponse.headers.get('content-type') || 'image/jpeg';

    let lastErr;
    for (const modelName of GEMINI_MODELS) {
      try {
        const model  = genAI.getGenerativeModel({ model: modelName });
        const result = await model.generateContent([
          PROMPT,
          { inlineData: { mimeType, data: base64 } },
        ]);
        const raw    = result.response.text();
        const parsed = parseAiResponse(raw);
        parsed.provider = `gemini (${modelName})`;
        console.log(`✅ Gemini model used: ${modelName}`);
        return parsed;
      } catch (err) {
        console.warn(`⚠️  Gemini model "${modelName}" failed: ${err.message}`);
        lastErr = err;
      }
    }
    throw lastErr; // all models failed
  };

  // ── Run with priority: OpenAI → Gemini ───────────────────────────────────
  try {
    let suggestions;

    if (openaiKey) {
      try {
        suggestions = await analyseWithOpenAI();
        console.log('✅ AI analysis complete (OpenAI GPT-4o)');
      } catch (openaiErr) {
        console.warn('⚠️  OpenAI failed, trying Gemini:', openaiErr.message);
        if (!geminiKey) throw openaiErr; // no fallback available
        suggestions = await analyseWithGemini();
        console.log('✅ AI analysis complete (Gemini fallback)');
      }
    } else {
      suggestions = await analyseWithGemini();
      console.log('✅ AI analysis complete (Gemini)');
    }

    return res.json(suggestions);
  } catch (err) {
    console.error('AI analysis error:', err.message);
    // Surface helpful messages for common API errors
    const status = err.status || err.httpStatusCode || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      message: `AI analysis failed: ${err.message}`,
    });
  }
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
