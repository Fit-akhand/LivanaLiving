// "Try demo" guests may play with made-up data, but never change settings or reach the outside world.
export const DEMO_CLOSED = [
  /^\/api\/(payment-settings|notification-settings|finance-settings|gateway|id-check|jobs|listings|support)\b/,
  /^\/api\/auth\/(me|organization)\b/,
  // Invitations make real sign-ins for real phone numbers.
  /invit/i,
]

// Uploaded files would go to cloud storage.
export const demoRefuses = (url, contentType = '') =>
  String(contentType).startsWith('multipart/') || DEMO_CLOSED.some((pattern) => pattern.test(String(url).split('?')[0]))
