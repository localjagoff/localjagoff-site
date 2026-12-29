// Backward-compatible shared error type used by PA tax and archived settlements.
class WantedError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fail = (message, status) => {
  throw new WantedError(message, status);
};
module.exports = { WantedError, fail };
