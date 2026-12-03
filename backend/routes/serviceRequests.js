import express from 'express';
import { body, validationResult } from 'express-validator';
import ServiceRequest from '../models/ServiceRequest.js';
import { auth } from '../middleware/auth.js';
import upload, { uploadFilesToCloudinary } from '../middleware/upload.js';
import { deleteFromCloudinary } from '../utils/cloudinary.js';
import { emailTemplates } from '../utils/emailTemplates.js';
import { sendEmail } from '../services/emailService.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const sanitize = (str) =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();

/**
 * Send confirmation emails without blocking the HTTP response.
 * Errors are logged but never propagate to the caller.
 */
const sendConfirmationEmails = (serviceRequest, referenceId) => {
  const clientName  = sanitize(serviceRequest.clientName);
  const clientEmail = serviceRequest.clientEmail;
  const serviceType = serviceRequest.serviceType;
  const adminEmail  = process.env.ADMIN_EMAIL || 'smarthubzstudio@gmail.com';
  const FROM        = process.env.GMAIL_USER_SECONDARY || 'smarthubzstudio@gmail.com';

  // Fire-and-forget — intentionally not awaited
  Promise.all([
    sendEmail(
      {
        from: FROM,
        to: clientEmail,
        subject: emailTemplates.serviceRequestConfirmation(clientName, serviceType, referenceId).subject,
        html:    emailTemplates.serviceRequestConfirmation(clientName, serviceType, referenceId).html,
        replyTo: adminEmail,
      },
      'secondary'
    ).then((r) => {
      if (r?.success) {
        console.log(`✅ Client confirmation sent to ${clientEmail} (#${referenceId})`);
        // Update emailSent flag asynchronously
        ServiceRequest.findByIdAndUpdate(serviceRequest._id, { emailSent: true }).catch(() => {});
      } else {
        console.error(`❌ Client confirmation failed (#${referenceId}):`, r?.error);
      }
    }),

    sendEmail(
      {
        from: FROM,
        to:   adminEmail,
        subject: emailTemplates.serviceRequestAdminNotification(clientName, clientEmail, serviceType, referenceId, serviceRequest.projectDetails).subject,
        html:    emailTemplates.serviceRequestAdminNotification(clientName, clientEmail, serviceType, referenceId, serviceRequest.projectDetails).html,
        replyTo: clientEmail,
      },
      'secondary'
    ).then((r) => {
      if (!r?.success) console.error(`❌ Admin notification failed (#${referenceId}):`, r?.error);
    }),
  ]).catch((err) => {
    console.error(`❌ Email dispatch error (#${referenceId}):`, err.message);
  });
};

// ---------------------------------------------------------------------------
// POST /api/service-requests — submit a new request (public)
// ---------------------------------------------------------------------------
router.post(
  '/',
  upload.array('attachments', 5),
  [
    body('serviceType').notEmpty().withMessage('Service type is required'),
    body('clientName').notEmpty().trim().withMessage('Name is required'),
    body('clientEmail').isEmail().withMessage('Valid email is required'),
    body('clientPhone').optional().trim(),
    body('projectDetails').notEmpty().withMessage('Project details are required'),
    body('termsAccepted').equals('true').withMessage('Terms must be accepted'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const {
        serviceType, clientName, clientEmail,
        clientPhone, projectDetails, termsAccepted,
        ...additionalData
      } = req.body;

      // Upload any attached files to Cloudinary
      let attachments = [];
      if (req.files && req.files.length > 0) {
        const uploaded = await uploadFilesToCloudinary(req.files, 'smarthub/service-requests');
        attachments = req.files.map((file, i) => ({
          fieldname:    file.fieldname,
          originalName: file.originalname,
          mimetype:     file.mimetype,
          size:         file.size,
          url:          uploaded[i].url,
          publicId:     uploaded[i].publicId,
        }));
        console.log(`✅ ${attachments.length} attachment(s) uploaded to Cloudinary`);
      }

      const serviceRequest = new ServiceRequest({
        serviceType,
        clientName,
        clientEmail,
        clientPhone,
        projectDetails,
        additionalData,
        attachments,
        termsAccepted: termsAccepted === 'true' || termsAccepted === true,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        emailSent: false,
        status: 'pending',
      });

      await serviceRequest.save();

      const referenceId = serviceRequest._id.toString().substring(0, 8).toUpperCase();
      console.log(`✅ Service request #${referenceId} saved — ${serviceType} from ${sanitize(clientName)}`);

      // Send emails asynchronously — response is not blocked
      sendConfirmationEmails(serviceRequest, referenceId);

      return res.status(201).json({
        success: true,
        message: 'Service request submitted successfully!',
        requestId:   serviceRequest._id,
        referenceId,
        info: 'Your request has been received. A confirmation email is on its way.',
      });
    } catch (error) {
      console.error('❌ Service request creation failed:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Error submitting service request. Please try again.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/service-requests — paginated list (admin only)
// ---------------------------------------------------------------------------
router.get('/', auth, async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;

    // Exclude attachment URLs from the list view — load them only on detail
    const [requests, total] = await Promise.all([
      ServiceRequest.find()
        .select('-attachments')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ServiceRequest.countDocuments(),
    ]);

    return res.json({
      success: true,
      total,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      requests,
    });
  } catch (error) {
    console.error('Error fetching service requests:', error);
    return res.status(500).json({ success: false, message: 'Error fetching requests' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/service-requests/:requestId — single request (admin only)
// ---------------------------------------------------------------------------
router.get('/:requestId', auth, async (req, res) => {
  try {
    const request = await ServiceRequest.findById(req.params.requestId);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }
    return res.json({ success: true, request });
  } catch (error) {
    console.error('Error fetching service request:', error);
    return res.status(500).json({ success: false, message: 'Error fetching request' });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/service-requests/:requestId/status — update status (admin only)
// ---------------------------------------------------------------------------

// Only these statuses trigger an outbound email to the client
const EMAIL_ON_STATUS = new Set(['reviewing', 'approved', 'completed', 'rejected']);

router.put(
  '/:requestId/status',
  auth,
  [
    body('status')
      .isIn(['pending', 'reviewing', 'approved', 'in-progress', 'completed', 'rejected'])
      .withMessage('Invalid status'),
    body('adminMessage').optional().trim(),
    body('internalNotes').optional().trim(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const request = await ServiceRequest.findById(req.params.requestId);
      if (!request) {
        return res.status(404).json({ success: false, message: 'Request not found' });
      }

      const { status: newStatus, adminMessage, internalNotes } = req.body;
      const referenceId = request._id.toString().substring(0, 8).toUpperCase();

      if (newStatus !== request.status) {
        request.status          = newStatus;
        request.statusUpdatedAt = new Date();

        if (EMAIL_ON_STATUS.has(newStatus)) {
          const FROM       = process.env.GMAIL_USER_SECONDARY || 'smarthubzstudio@gmail.com';
          const adminEmail = process.env.ADMIN_EMAIL           || FROM;
          const template   = emailTemplates.serviceRequestStatusUpdate(
            request.clientName, referenceId, newStatus, adminMessage || ''
          );

          // Non-blocking
          sendEmail(
            { from: FROM, to: request.clientEmail, subject: template.subject, html: template.html, replyTo: adminEmail },
            'secondary'
          ).then((r) => {
            if (r?.success) console.log(`✅ Status email sent (#${referenceId} → ${newStatus})`);
            else console.error(`❌ Status email failed (#${referenceId}):`, r?.error);
          }).catch((err) => console.error(`❌ Status email error:`, err.message));
        }
      }

      if (internalNotes !== undefined) request.internalNotes = internalNotes;
      if (adminMessage  !== undefined) request.adminMessage  = adminMessage;

      await request.save();

      return res.json({ success: true, message: 'Status updated', request });
    } catch (error) {
      console.error('Error updating status:', error);
      return res.status(500).json({ success: false, message: 'Error updating status' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/service-requests/:requestId — remove request (admin only)
// ---------------------------------------------------------------------------
router.delete('/:requestId', auth, async (req, res) => {
  try {
    const request = await ServiceRequest.findByIdAndDelete(req.params.requestId);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    // Clean up any Cloudinary attachments
    const toDelete = (request.attachments || []).filter(a => a.publicId);
    if (toDelete.length > 0) {
      await Promise.all(toDelete.map(a => deleteFromCloudinary(a.publicId)));
    }

    return res.json({ success: true, message: 'Request deleted' });
  } catch (error) {
    console.error('Error deleting service request:', error);
    return res.status(500).json({ success: false, message: 'Error deleting request' });
  }
});

export default router;
