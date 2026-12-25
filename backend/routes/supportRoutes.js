const express = require('express');
const { supportFormLimiter } = require('../middleware/formRateLimiters');
const { sendToAny, supportAddresses } = require('../services/mailer');
const { getSupportNotificationTemplate } = require('../utils/emailTemplates');
const { isValidEmail, stripControlChars } = require('../utils/formValidation');
const { handleErrors, RequestError } = require('../utils/requestError');

const router = express.Router();

/** A text of the form, or an error when it is no text or too long. */
const text = (value, max) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max) throw new RequestError(400, 'Invalid or too long input.');
  return value.trim();
};

router.post('/', supportFormLimiter, handleErrors(async (req, res) => {
  const body = req.body || {};
  const firstName = text(body.firstName, 100);
  const lastName = text(body.lastName, 100);
  const phone = text(body.phone, 40);
  const message = text(body.message, 5000);
  if (!firstName || !body.email || !message) throw new RequestError(400, 'Please give your name, your email address and a message.');
  if (!isValidEmail(body.email)) throw new RequestError(400, 'Please provide a valid email address.');

  const sent = await sendToAny(
    supportAddresses(),
    `[SUPPORT] New Message from ${stripControlChars(`${firstName} ${lastName}`)}`.trim(),
    getSupportNotificationTemplate({ firstName, lastName, userEmail: body.email, phone, message }),
    `${firstName} ${lastName} (${body.email}${phone ? `, ${phone}` : ''}) wrote:\n\n${message}`
  );
  if (!sent) throw new RequestError(503, 'Your message could not be sent right now. Please try again later.');
  res.json({ success: true, message: 'Your message is sent. We will get back to you soon!' });
}));

module.exports = router;
