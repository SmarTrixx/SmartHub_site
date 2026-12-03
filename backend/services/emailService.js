import nodemailer from 'nodemailer';

let transporterPrimary   = null;
let transporterSecondary = null;

let primaryReady   = false;
let secondaryReady = false;
let primaryError   = null;
let secondaryError = null;

// ---------------------------------------------------------------------------
// Initialise
// ---------------------------------------------------------------------------
export const initializeEmailService = async () => {
  const {
    GMAIL_USER, GMAIL_PASSWORD,
    GMAIL_USER_SECONDARY, GMAIL_PASSWORD_SECONDARY,
  } = process.env;

  const makeTransport = (user, pass) =>
    nodemailer.createTransport({
      host:   'smtp.gmail.com',
      port:   465,
      secure: true,
      auth:   { user, pass },
    });

  if (GMAIL_USER && GMAIL_PASSWORD) {
    transporterPrimary = makeTransport(GMAIL_USER, GMAIL_PASSWORD);
    transporterPrimary.verify((err) => {
      if (err) {
        primaryReady = false;
        primaryError = err.message;
        console.error('❌ Primary mail failed:', err.message);
      } else {
        primaryReady = true;
        primaryError = null;
        console.log('✅ Primary mail ready:', GMAIL_USER);
      }
    });
  }

  if (GMAIL_USER_SECONDARY && GMAIL_PASSWORD_SECONDARY) {
    transporterSecondary = makeTransport(GMAIL_USER_SECONDARY, GMAIL_PASSWORD_SECONDARY);
    transporterSecondary.verify((err) => {
      if (err) {
        secondaryReady = false;
        secondaryError = err.message;
        console.error('❌ Secondary mail failed:', err.message);
      } else {
        secondaryReady = true;
        secondaryError = null;
        console.log('✅ Secondary mail ready:', GMAIL_USER_SECONDARY);
      }
    });
  }
};

// ---------------------------------------------------------------------------
// Send
// ---------------------------------------------------------------------------
export const sendEmail = async (mailOptions, type = 'primary', retries = 2) => {
  const transporter = type === 'secondary' ? transporterSecondary : transporterPrimary;

  if (!transporter) {
    return { success: false, error: `${type} email transporter not initialised` };
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await transporter.sendMail(mailOptions);
      return { success: true };
    } catch (err) {
      if (attempt === retries) {
        return { success: false, error: err.message };
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
};

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------
export const getEmailServiceStatus = () => ({
  primary: {
    ready: primaryReady,
    error: primaryError,
    email: process.env.GMAIL_USER || null,
  },
  secondary: {
    ready: secondaryReady,
    error: secondaryError,
    email: process.env.GMAIL_USER_SECONDARY || null,
  },
});
