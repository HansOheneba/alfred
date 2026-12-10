export const EMAIL_OTP_EXPIRY_SECONDS = 60 * 60;

export const EMAIL_OTP_LENGTH = 6;

export function emailOtpDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, EMAIL_OTP_LENGTH);
}

export function isEmailOtp(code: string): boolean {
  return code.length === EMAIL_OTP_LENGTH && /^\d+$/.test(code);
}

export function formatEmailOtpExpiry(seconds: number): string {
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error("Email OTP expiry must be a positive whole number of seconds.");
  }
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  }
  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}
