// Privacy and Terms, open to everyone. Plain words about what this app really does.
// DRAFT: the owner reads the wording before it goes live.
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui'
import { BRAND } from '../../config/brand'
import { PublicShell } from './PublicShell'

const UPDATED = '29/12/2026'

function LegalPage({ title, intro, sections, other }) {
  return (
    <PublicShell wide>
      <Card className="p-5 sm:p-8">
        <h1 className="font-display text-3xl text-ink-950">{title}</h1>
        <p className="mt-1 text-sm text-ink-600">Last changed {UPDATED}</p>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-800">{intro}</p>
        {sections.map(([heading, lines]) => (
          <section key={heading} className="mt-6">
            <h2 className="text-lg font-semibold text-ink-950">{heading}</h2>
            <ul className="mt-2 grid list-disc gap-1.5 pl-5 text-[15px] leading-relaxed text-ink-800">
              {lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </section>
        ))}
        <p className="mt-8 flex flex-wrap gap-x-5 border-t border-line pt-2 text-sm font-medium text-brand">
          <Link to={other[0]} className="inline-flex min-h-11 items-center hover:underline">{other[1]}</Link>
          <Link to="/login" className="inline-flex min-h-11 items-center hover:underline">Sign in</Link>
        </p>
      </Card>
    </PublicShell>
  )
}

export function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      intro={`This page says what ${BRAND.company} keeps about you in the ${BRAND.name} app, why, and what you can ask for.`}
      other={['/terms', 'Terms']}
      sections={[
        ['What we keep', [
          'Your name, mobile number, e-mail if you give it, and your picture.',
          'Details for your stay: family contact, address, college or work, and copies of your ID papers. We keep only the last 4 digits of an ID number as text.',
          'Your room and bed, agreement, rent, security deposit, payments, receipts, complaints and guests.',
          'For people who work with us: attendance, salary and advances.',
          'If you ask about a room or reserve a bed: your name, number and what you asked.',
        ]],
        ['Why we keep it', [
          'To give you your room, make the agreement, collect rent and give receipts.',
          'To send messages about rent, payments, complaints and your stay.',
          'To keep the house safe and follow the law, such as police verification of residents.',
        ]],
        ['Who can see it', [
          'You see your own details. The owner sees everything. A manager or team member sees only the properties and parts the owner has allowed.',
          'Companies that run the app for us keep or carry the data: hosting, the database, file storage and message sending.',
          'The police or another authority, when the law asks for it.',
          'We do not sell your details and we show no advertising.',
        ]],
        ['How it is kept', [
          'Your password is stored in a form that nobody can read. ID papers are private files and open only for people who are allowed.',
          'The app uses only the cookies needed to keep you signed in.',
          'If the app has a fault, a short note about it is kept for 30 days, without phone numbers or e-mails.',
        ]],
        ['What you can ask for', [
          'Ask the property team to correct a wrong detail.',
          'Residents can ask in Profile to have their account deleted. The owner can approve it after you have moved out.',
          'Deleting removes your sign-in, phone number, e-mail and picture, and your ID papers if the owner chooses that. Your name, rent, receipts and signed agreements stay, because they are part of the accounts.',
        ]],
        ['Questions', ['Ask your property manager or the owner. Their numbers are in the app under Contacts.']],
      ]}
    />
  )
}

export function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      intro={`These are the rules for using the ${BRAND.name} app. Your stay itself follows the agreement you signed. If the two differ, the signed agreement counts.`}
      other={['/privacy', 'Privacy']}
      sections={[
        ['Your sign-in', [
          'Sign-ins are given by the property. Use your own, and keep the password to yourself.',
          'Tell the property team at once if someone else may be using your sign-in.',
        ]],
        ['Payments', [
          'Rent is paid to the account shown in the app or in cash to the property team.',
          'A payment you enter counts only after the team has checked and verified it. Then you get a receipt.',
          'Enter only payments you have really made, with the right transaction number.',
          'Security deposits, notice and money back follow your signed agreement.',
        ]],
        ['What you add', [
          'Give true details and your own ID papers.',
          'Use complaints, messages and photos for matters of the property only.',
        ]],
        ['Fair use', [
          'Do not try to open other people’s details or disturb the app.',
          'The owner can stop a sign-in that is misused.',
        ]],
        ['The app', [
          'We try to keep the app running, but it can be down for repairs or faults. Your rent and agreement stay the same meanwhile.',
          'These terms may change. The date above shows the last change.',
          'Indian law applies.',
        ]],
      ]}
    />
  )
}
