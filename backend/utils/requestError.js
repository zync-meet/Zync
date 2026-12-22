/** An error whose message is safe to show to the person who made the request. */
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { RequestError };
