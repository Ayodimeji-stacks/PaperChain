/** An error whose message is safe to show the user, with an HTTP status. */
export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export class AuthError extends AppError {
  constructor(message = 'Please log in') {
    super(message, 401);
  }
}
