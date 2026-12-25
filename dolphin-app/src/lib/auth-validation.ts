const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export const PASSWORD_HINT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;

export interface FieldErrors {
  email?: string;
  password?: string;
  confirmation?: string;
}

export function validateEmail(email: string): FieldErrors {
  return EMAIL_PATTERN.test(email) ? {} : { email: 'Enter an email like name@example.com.' };
}

export function validateNewPassword(password: string, confirmation: string): FieldErrors {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { password: PASSWORD_HINT };
  }
  return password === confirmation ? {} : { confirmation: 'The passwords do not match.' };
}
