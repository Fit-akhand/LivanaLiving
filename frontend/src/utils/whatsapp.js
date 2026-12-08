// Twilio's id for a WhatsApp template: HX followed by 32 hexadecimal characters.
export const isTemplateId = (value) => /^HX[0-9a-fA-F]{32}$/.test(String(value).trim())
