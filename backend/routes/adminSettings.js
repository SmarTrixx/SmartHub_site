import express from 'express';
import { getEmailServiceStatus } from '../services/emailService.js';
import { auth } from '../middleware/auth.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// GET /api/admin/settings
// ---------------------------------------------------------------------------
router.get('/', auth, (req, res) => {
  try {
    const email = getEmailServiceStatus();

    return res.json({
      success: true,
      settings: {
        email: {
          primary: {
            account:    email.primary.email   || 'Not configured',
            status:     email.primary.ready   ? 'connected' : 'disconnected',
            error:      email.primary.error   || null,
            configured: !!process.env.GMAIL_USER && !!process.env.GMAIL_PASSWORD,
          },
          secondary: {
            account:    email.secondary.email  || 'Not configured',
            status:     email.secondary.ready  ? 'connected' : 'disconnected',
            error:      email.secondary.error  || null,
            configured: !!process.env.GMAIL_USER_SECONDARY && !!process.env.GMAIL_PASSWORD_SECONDARY,
          },
        },
      },
      system: {
        environment: process.env.NODE_ENV || 'development',
        timestamp:   new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('❌ Admin settings error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to retrieve admin settings' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/settings/email-status
// ---------------------------------------------------------------------------
router.get('/email-status', auth, (req, res) => {
  try {
    const email = getEmailServiceStatus();

    return res.json({
      success: true,
      email: {
        primary: {
          configured: !!process.env.GMAIL_USER && !!process.env.GMAIL_PASSWORD,
          ready:      email.primary.ready,
          error:      email.primary.error   || null,
          account:    email.primary.email   || 'Not configured',
        },
        secondary: {
          configured: !!process.env.GMAIL_USER_SECONDARY && !!process.env.GMAIL_PASSWORD_SECONDARY,
          ready:      email.secondary.ready,
          error:      email.secondary.error  || null,
          account:    email.secondary.email  || 'Not configured',
        },
      },
    });
  } catch (err) {
    console.error('❌ Email status error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to retrieve email status' });
  }
});

export default router;
