import { PageHeader, Tabs } from '../../components/ui'
import { AccountantManage } from './AccountantManage'
import { AccountsBank } from './AccountsBank'
import { AccountsCash } from './AccountsCash'
import { AccountsExpenses } from './AccountsExpenses'
import { AccountsHome } from './AccountsHome'
import { AccountsMonths } from './AccountsMonths'
import { QuestionList } from './AccountQuestions'
import { useScope } from './shared'

// The accountant's own app: one page each.
export const AccountsHomePage = () => <div><PageHeader title="Accounts" description="What to check this month." /><AccountsHome /></div>
export const AccountsExpensesPage = () => <div><PageHeader title="Check expenses" description="Open an entry, look at the bill, and mark it when it is right." /><AccountsExpenses /></div>
export const AccountsCashPage = () => <div><PageHeader title="Cash with managers" /><AccountsCash /></div>
export const AccountsBankPage = () => <div><PageHeader title="Bank statement" description="Every line of the bank beside what is in the app." /><AccountsBank /></div>
export const AccountsMonthsPage = () => <div><PageHeader title="Month end" description="Look at the month, then send it to the owner." /><AccountsMonths /></div>
export const AccountsQuestionsPage = () => <div><PageHeader title="Questions" description="Ask, read the answer, and settle it." /><QuestionList /></div>

// The owner sees the same under one page.
const TABS = { home: ['Overview', AccountsHome], expenses: ['Expenses', AccountsExpenses], cash: ['Cash', AccountsCash], bank: ['Bank', AccountsBank], months: ['Months', AccountsMonths], questions: ['Questions', QuestionList], people: ['Accountant', AccountantManage] }
export function AccountsCheckPage() {
  const { params, open } = useScope()
  const tab = TABS[params.get('tab')] ? params.get('tab') : 'home'
  const Section = TABS[tab][1]
  return (
    <div>
      <PageHeader title="Accounts check" description="What the accountant checked, counted and asked." />
      <Tabs tabs={Object.entries(TABS).map(([id, [label]]) => ({ id, label }))} value={tab} onChange={open} />
      <div className="mt-5"><Section /></div>
    </div>
  )
}
