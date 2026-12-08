// What the licence agreement needs about a person. The server applies the same rules and has the last word.
export const isFullName = (value) => {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean)
  const long = (word) => word.replace(/[^\p{L}\p{M}]/gu, '').length > 1
  return words.length > 1 && long(words[0]) && long(words[words.length - 1])
}

const NAMES = [['tenantName', 'Resident’s full name'], ['fatherName', 'Father’s full name'], ['motherName', 'Mother’s full name']]

export const missingPersonDetails = ({ name, gender, details = {}, idLast4 }) => {
  const missing = []
  const names = { tenantName: name, fatherName: details.fatherName, motherName: details.motherName }
  for (const [key, label] of NAMES) {
    if (!String(names[key] || '').trim()) missing.push(label)
    else if (!details.singleNameOk && !isFullName(names[key])) missing.push(`${label} (first and last name)`)
  }
  if (!gender) missing.push('Gender')
  if (!String(details.permanentAddress || '').trim()) missing.push('Permanent address')
  if (!details.idType) missing.push('ID type')
  const typed = String(details.idNumber || '').replace(/[\s-]/g, '')
  if (!(idLast4 || details.idLast4) && typed.length < 4) missing.push('ID number')
  return missing
}
