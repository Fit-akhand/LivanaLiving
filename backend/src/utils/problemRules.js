import crypto from 'node:crypto'

// No 0/O and no 1/I, so a code can be read out on the phone.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const problemCode = () => Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')

// Takes out links, e-mails, quoted values, ids and phone numbers before a message is kept.
export const cleanMessage = (message) =>
  String(message || 'Unknown problem')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]')
    .replace(/[^\s@"'<>(]+@[^\s@"'<>)]+/g, '[email]')
    .replace(/(["'`“‘])(?:(?!["'`”’]).)*["'`”’]/g, '[value]')
    .replace(/\b[a-f\d]{24}\b/gi, '[id]')
    .replace(/\+?\d[\d\s-]{6,}\d/g, '[number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)

// The address without the part after "?", ids, numbers, or the secret part of a link.
export const cleanPath = (url) =>
  String(url || '')
    .split('?')[0]
    .split('/')
    .map((part) => (/^[a-f\d]{24}$/i.test(part) || /\d{5,}/.test(part) || /[@%]/.test(part) || part.length > 24 ? ':id' : part))
    .join('/')
    .slice(0, 200)
