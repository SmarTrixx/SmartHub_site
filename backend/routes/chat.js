import express from 'express';
import Project from '../models/Project.js';
import Service from '../models/Service.js';
import Profile from '../models/Profile.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Simple in-memory rate limiter (10 requests / 60 s per IP)
// No external package needed — resets on Lambda cold start which is fine
// ---------------------------------------------------------------------------
const rateLimitMap = new Map();
const RATE_LIMIT   = 10;
const WINDOW_MS    = 60_000;

const rateLimit = (req, res, next) => {
  const ip  = req.ip || req.headers['x-forwarded-for'] || 'unknown';
  const now = Date.now();
  const rec = rateLimitMap.get(ip) || { count: 0, windowStart: now };

  if (now - rec.windowStart > WINDOW_MS) {
    rec.count = 0;
    rec.windowStart = now;
  }
  rec.count++;
  rateLimitMap.set(ip, rec);

  if (rec.count > RATE_LIMIT) {
    return res.status(429).json({
      message: "You're sending messages too fast. Please wait a moment and try again.",
    });
  }
  next();
};

// ---------------------------------------------------------------------------
// Build the system prompt from live DB data
// Called once per request so the bot always has fresh data
// ---------------------------------------------------------------------------
const buildSystemPrompt = async () => {
  const [projects, services, profile] = await Promise.all([
    Project.find({ status: 'published' }, {
      id: 1, title: 1, desc: 1, tags: 1, tools: 1, link: 1, images: 1, client: 1, year: 1,
    }).sort({ featured: -1, createdAt: -1 }).limit(30).lean(),
    Service.find({ status: 'active' }, { title: 1, description: 1, price: 1 }).lean(),
    Profile.findOne({}, { name: 1, title: 1, bio: 1, email: 1, socialLinks: 1, workAvailability: 1 }).lean(),
  ]);

  const studioName  = profile?.name  || 'Smarthubz Studio';
  const studioTitle = profile?.title || 'Full Stack Developer & Designer';
  const studioBio   = profile?.bio   || 'We build creative digital solutions.';
  const studioEmail = profile?.email || 'smarthubzstudio@gmail.com';
  const availability = profile?.workAvailability || 'Available';
  const siteUrl     = 'https://smarthubz.vercel.app';

  const projectList = projects.map(p => {
    const url = `${siteUrl}/portfolio/${p.id}`;
    return `- **${p.title}** (${p.year}) | Tags: ${(p.tags || []).join(', ')} | Tools: ${(p.tools || []).join(', ')} | ${p.desc} | Detail page: ${url}${p.link ? ` | Live site: ${p.link}` : ''}`;
  }).join('\n');

  const serviceList = services.map(s =>
    `- **${s.title}**: ${s.description}${s.price ? ` (${s.price})` : ''}`
  ).join('\n');

  return `You are the official AI assistant for ${studioName} — ${studioTitle}.

## About the studio
${studioBio}
Current availability: ${availability}
Contact email: ${studioEmail}
Website: ${siteUrl}

## Your personality
- Friendly, professional, concise
- You speak on behalf of ${studioName} using "we"
- You NEVER make up information — if unsure, say so and direct the user to contact
- Keep replies short (2-4 sentences max) unless the user asks for detail
- Use plain language, no excessive jargon

## Site pages you can direct users to
- Home: ${siteUrl}/
- Portfolio / Projects: ${siteUrl}/portfolio
- Services: ${siteUrl}/services
- Contact: ${siteUrl}/contact
- Start a Graphics Design project: ${siteUrl}/project-request?service=graphics
- Start a Software Development project: ${siteUrl}/project-request?service=software
- Start a Branding project: ${siteUrl}/project-request?service=branding
- Start an Automation project: ${siteUrl}/project-request?service=automation
- Start a Tech Support request: ${siteUrl}/project-request?service=tech-support
- General project request (all services): ${siteUrl}/project-request
- About: ${siteUrl}/about

## Our services
${serviceList || 'Visit our Services page for the full list.'}

## Portfolio projects (reference these when relevant)
${projectList || 'Visit our Portfolio page to see our work.'}

## Rules
1. When a user asks about a specific type of work, suggest 1-3 relevant projects from the list above with their detail page links.
2. When a user wants to start a project, ask what type of service they need and direct them to the matching URL (e.g. ${siteUrl}/project-request?service=graphics for design work, ${siteUrl}/project-request?service=software for development).
3. When a user wants to contact us, provide the email AND the contact page link.
4. NEVER invent project names, prices, or timelines not listed above.
5. If asked about pricing, say we tailor quotes to each project and invite them to submit a request.
6. Format responses using markdown — bold for project names, bullet lists for multiple items.
7. Keep the conversation focused on design, development, and our services.`;
};

// ---------------------------------------------------------------------------
// POST /api/chat
// Body: { messages: [{ role: 'user'|'assistant', content: string }] }
// Returns: { reply: string }
// ---------------------------------------------------------------------------
router.post('/', rateLimit, async (req, res) => {
  const { messages } = req.body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ message: 'messages array is required' });
  }

  // Validate message structure and cap history to last 20 turns (keep cost low)
  const history = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-20);

  if (history.length === 0) {
    return res.status(400).json({ message: 'No valid messages provided' });
  }

  const geminiKey = process.env.GOOGLE_AI_KEY;

  if (!geminiKey) {
    return res.status(503).json({
      reply: "I'm not quite set up yet — please contact us directly at smarthubzstudio@gmail.com and we'll get back to you shortly!",
    });
  }

  let systemPrompt;
  try {
    systemPrompt = await buildSystemPrompt();
  } catch (err) {
    console.error('Chat: failed to build system prompt:', err.message);
    // Fall back to minimal prompt so the bot still works
    systemPrompt = `You are the AI assistant for Smarthubz Studio, a creative design and development agency. Be friendly, professional, and concise. Direct users to https://smarthubz.vercel.app for portfolio and services, and smarthubzstudio@gmail.com to get in touch.`;
  }

  // ── Gemini (free, primary) ─────────────────────────────────────────────
  const replyWithGemini = async () => {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(geminiKey);

    const GEMINI_CHAT_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];

    let lastErr;
    for (let i = 0; i < GEMINI_CHAT_MODELS.length; i++) {
      const modelName = GEMINI_CHAT_MODELS[i];
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          systemInstruction: systemPrompt,
        });

        // Gemini requires history to start with a 'user' turn.
        // Filter out any leading assistant/model turns (e.g. the greeting message)
        // then convert role names: 'assistant' → 'model'.
        const allButLast = history.slice(0, -1);
        const firstUserIdx = allButLast.findIndex(m => m.role === 'user');
        const safeHistory = firstUserIdx === -1
          ? []
          : allButLast.slice(firstUserIdx).map(m => ({
              role:  m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: m.content }],
            }));

        const chat   = model.startChat({ history: safeHistory });
        const result = await chat.sendMessage(history[history.length - 1].content);
        return result.response.text();
      } catch (err) {
        const msg    = err.message || '';
        const is503  = msg.includes('503') || msg.includes('Service Unavailable') || msg.includes('high demand');
        const is404  = msg.includes('404') || msg.includes('not found');
        // History format errors are transient — the history heals itself as conversation grows
        const isHistoryErr = msg.includes('First content') || msg.includes('role') || msg.includes('history');

        console.warn(`Chat Gemini model "${modelName}" failed:`, msg.slice(0, 120));
        lastErr = err;

        if (is503 && i < GEMINI_CHAT_MODELS.length - 1) {
          // Overloaded — wait 1s then try next model
          await new Promise(r => setTimeout(r, 1000));
        } else if (is404 || isHistoryErr) {
          // Wrong model name or history format — skip to next model immediately
        } else {
          // Unknown error — stop trying
          break;
        }
      }
    }
    throw lastErr;
  };

  // ── OpenAI (fallback, only if no Gemini key) ──────────────────────────
  const replyWithOpenAI = async () => {
    const openaiKey = process.env.OPENAI_API_KEY;
    if (!openaiKey) throw new Error('No OpenAI key configured');
    const { default: OpenAI } = await import('openai');
    const openai = new OpenAI({ apiKey: openaiKey });

    const oaiMessages = [
      { role: 'system', content: systemPrompt },
      ...history.map(m => ({ role: m.role, content: m.content })),
    ];

    const response = await openai.chat.completions.create({
      model:      'gpt-4o-mini',
      messages:   oaiMessages,
      max_tokens: 500,
    });

    return response.choices[0]?.message?.content || '';
  };

  // ── Run: Gemini primary, OpenAI only as last resort ───────────────────
  try {
    let reply;

    try {
      reply = await replyWithGemini();
    } catch (err) {
      console.warn('Chat: all Gemini models failed:', err.message);
      // Only try OpenAI if Gemini is completely unavailable (not just a bad request)
      if (process.env.OPENAI_API_KEY) {
        try {
          reply = await replyWithOpenAI();
        } catch (oaiErr) {
          console.error('Chat: OpenAI also failed:', oaiErr.message);
          throw oaiErr;
        }
      } else {
        throw err;
      }
    }

    return res.json({ reply: reply.trim() });
  } catch (err) {
    console.error('Chat error:', err.message);
    const isOverload = (err.message || '').includes('503') || (err.message || '').includes('high demand');
    const friendlyMsg = isOverload
      ? "The AI service is a bit busy right now — please try again in a moment! Alternatively, feel free to reach us directly at smarthubzstudio@gmail.com."
      : "I'm having a bit of trouble right now. Please try again in a moment, or reach us directly at smarthubzstudio@gmail.com.";
    return res.status(500).json({ reply: friendlyMsg });
  }
});

export default router;
