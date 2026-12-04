import express from 'express';
import { body, validationResult } from 'express-validator';
import Profile from '../models/Profile.js';
import { auth } from '../middleware/auth.js';
import upload, { uploadFileToCloudinary } from '../middleware/upload.js';
import { deleteFromCloudinary, generateUploadSignature, getPublicIdFromUrl } from '../utils/cloudinary.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// GET /api/profile/sign-upload — generate a Cloudinary signature for direct upload
// ---------------------------------------------------------------------------
router.get('/sign-upload', auth, (req, res) => {
  const folder = req.query.folder || 'smarthub/avatars';
  return res.json(generateUploadSignature(folder));
});

// ---------------------------------------------------------------------------
// GET /api/profile — public
// ---------------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    let profile = await Profile.findOne(
      {},
      // Exclude internal Cloudinary publicIds from the public response
      { avatarPublicId: 0, 'team.avatarPublicId': 0 }
    ).lean();

    if (!profile) {
      const created = new Profile({ name: 'Your Name', email: 'your@email.com' });
      await created.save();
      profile = created.toObject();
    }

    // Short private cache — allows browser back-navigation to be instant
    // but does not let CDN cache a cold-start empty response
    res.set('Cache-Control', 'private, max-age=30');
    return res.json(profile);
  } catch (error) {
    console.error('Error fetching profile:', error);
    return res.status(500).json({ message: 'Error fetching profile' });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/profile — update (admin only)
// ---------------------------------------------------------------------------
router.put(
  '/',
  auth,
  upload.any(),
  [
    body('name').notEmpty().withMessage('Name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('title').optional().trim(),
    body('bio').optional().trim(),
    body('phone').optional().trim(),
    body('location').optional().trim(),
    body('website').optional().trim(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      let profile = await Profile.findOne();
      if (!profile) {
        profile = new Profile();
      }

      const {
        name, title, bio, email, phone, location, website,
        mission, values, team, stats, socialLinks,
        workAvailability, availableTime,
      } = req.body;

      console.log('[Profile Update] Received socialLinks:', socialLinks, 'Type:', typeof socialLinks);

      // Basic fields
      if (name)              profile.name             = name;
      if (title)             profile.title            = title;
      if (bio)               profile.bio              = bio;
      if (email)             profile.email            = email;
      if (phone)             profile.phone            = phone;
      if (location)          profile.location         = location;
      if (website)           profile.website          = website;
      if (mission)           profile.mission          = mission;
      if (workAvailability)  profile.workAvailability = workAvailability;
      if (availableTime !== undefined) profile.availableTime = availableTime;

      // ── Avatar ────────────────────────────────────────────────────────────
      const avatarFile = req.files?.find((f) => f.fieldname === 'avatar');
      if (avatarFile) {
        if (profile.avatarPublicId) await deleteFromCloudinary(profile.avatarPublicId);
        const result        = await uploadFileToCloudinary(avatarFile, 'smarthub/avatars');
        profile.avatar      = result.url;
        profile.avatarPublicId = result.publicId;
        console.log('✅ Avatar uploaded to Cloudinary:', result.url);
      } else if (req.body.avatarUrl) {
        // Direct-upload path: browser uploaded to Cloudinary, sent us the URL
        if (profile.avatarPublicId) await deleteFromCloudinary(profile.avatarPublicId);
        profile.avatar         = req.body.avatarUrl;
        profile.avatarPublicId = req.body.avatarPublicId || getPublicIdFromUrl(req.body.avatarUrl);
        console.log('✅ Avatar URL saved from direct upload:', profile.avatar);
      }

      // ── Social links ──────────────────────────────────────────────────────
      if (socialLinks) {
        let parsed = socialLinks;
        if (typeof socialLinks === 'string') {
          try {
            parsed = JSON.parse(socialLinks);
            console.log('[Profile Update] Parsed socialLinks from JSON:', parsed);
          } catch (err) {
            console.error('[Profile Update] Failed to parse socialLinks:', err);
          }
        }
        profile.socialLinks = { ...profile.socialLinks, ...parsed };
        console.log('[Profile Update] Final socialLinks saved:', profile.socialLinks);
      }

      // ── Values ────────────────────────────────────────────────────────────
      if (values) {
        profile.values = JSON.parse(values);
      }

      // ── Team ──────────────────────────────────────────────────────────────
      if (team) {
        const parsedTeam = JSON.parse(team);

        console.log('[Team Update] Files received:', req.files?.map((f) => f.fieldname));

        for (const [idx, member] of parsedTeam.entries()) {
          const teamAvatarFile = req.files?.find((f) => f.fieldname === `teamAvatar_${idx}`);
          console.log(`[Team Update] Member ${idx} (${member.name}): avatar file ${teamAvatarFile ? 'found' : 'not found'}`);

          if (teamAvatarFile) {
            const oldMember = profile.team?.[idx];
            if (oldMember?.avatarPublicId) await deleteFromCloudinary(oldMember.avatarPublicId);
            const result           = await uploadFileToCloudinary(teamAvatarFile, 'smarthub/team');
            member.avatar          = result.url;
            member.avatarPublicId  = result.publicId;
            console.log(`✅ Team member ${idx} avatar uploaded:`, result.url);
          } else if (member.avatarUrl) {
            // Direct-upload path
            const oldMember = profile.team?.[idx];
            if (oldMember?.avatarPublicId) await deleteFromCloudinary(oldMember.avatarPublicId);
            member.avatar         = member.avatarUrl;
            member.avatarPublicId = member.avatarPublicId || getPublicIdFromUrl(member.avatarUrl);
            delete member.avatarUrl;
          } else if (profile.team?.[idx]?.avatar) {
            // Preserve the existing avatar and publicId if no new file provided
            member.avatar         = profile.team[idx].avatar;
            member.avatarPublicId = profile.team[idx].avatarPublicId;
          }

          // Remove the temporary marker used by the frontend
          delete member._fileIndex;
        }

        profile.team = parsedTeam;
      }

      // ── Stats ─────────────────────────────────────────────────────────────
      if (stats) {
        profile.stats = { ...profile.stats, ...JSON.parse(stats) };
      }

      await profile.save();

      res.json({ message: 'Profile updated successfully', profile });
    } catch (error) {
      console.error('Error updating profile:', error);
      res.status(500).json({ message: 'Error updating profile' });
    }
  }
);

export default router;
