const { sendInternalError } = require('./errorResponses');

/** An error whose message is safe to show to the person who made the request. */
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wraps a route: a RequestError becomes its own answer, anything else a plain server error. */
const handleErrors = (action) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
    return sendInternalError(res, error, 'Server error');
  }
};

module.exports = { handleErrors, RequestError };
