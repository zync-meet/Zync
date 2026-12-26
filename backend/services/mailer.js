const google = require('@googleapis/gmail');
const nodemailer = require('nodemailer');
const { googleClient } = require('./googleMeet');

/**
 * Emails go out through SMTP when that is set up, else through the Gmail
 * account of Zync (GOOGLE_REFRESH_TOKEN).
 */
const throughSmtp = (host) =>
  nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || process.env.EMAIL_PORT || 587),
    secure: (process.env.SMTP_PORT || process.env.EMAIL_PORT) === '465',
    auth: {
      user: process.env.SMTP_USER || process.env.EMAIL_USER,
      pass: process.env.SMTP_PASS || process.env.EMAIL_PASS,
    },
  });

const throughGmail = async (mail) => {
  const { message } = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(mail);
  const { data } = await google.gmail({ version: 'v1', auth: googleClient }).users.messages.send({
    userId: 'me',
    requestBody: { raw: message.toString('base64url') },
  });
  return data;
};

/**
 * @returns what the mail service answered, or null when no mail account is set
 * up or its login does not work. Any other failure is thrown.
 */
const sendZyncEmail = async (to, subject, html, text) => {
  const host = process.env.SMTP_HOST || process.env.EMAIL_HOST;
  const mail = { to, subject, html, ...(text ? { text } : {}) };
  try {
    if (host) {
      const user = process.env.SMTP_USER || process.env.EMAIL_USER;
      return await throughSmtp(host).sendMail({ ...mail, from: { name: 'Zync', address: process.env.SMTP_FROM || user } });
    }
    if (process.env.GOOGLE_REFRESH_TOKEN) return await throughGmail(mail);
    console.warn('[mailer] Not sent: no mail account is set up');
    return null;
  } catch (error) {
    const badLogin = error.code === 'EAUTH' || error.response?.status === 401 || error.message === 'invalid_grant';
    if (!badLogin) throw error;
    console.error('[mailer] Not sent: the login of the mail account does not work');
    return null;
  }
};

/** Sends to several people. @returns whether at least one of them got it */
const sendToAny = async (people, subject, html, text) => {
  const results = await Promise.allSettled(people.map((to) => sendZyncEmail(to, subject, html, text)));
  for (const { reason } of results) if (reason) console.error('[mailer] Failed:', reason);
  return results.some(({ value }) => Boolean(value));
};

const listOf = (value) => (value || '').split(',').map((item) => item.trim()).filter(Boolean);
/** Who reads what people write to Zync. */
const supportAddresses = () => {
  const set = listOf(process.env.SUPPORT_RECIPIENTS);
  return set.length ? set : ['consolemaster.app@gmail.com'];
};

module.exports = { listOf, sendToAny, sendZyncEmail, supportAddresses, throughSmtp };
