import { useSearchParams } from 'react-router-dom'
import { Card } from '../../components/ui'

// Where DigiLocker sends a person back to. It shows no personal data.
export function IdCheckDonePage() {
  const [params] = useSearchParams()
  const failed = String(params.get('success')).toLowerCase() === 'false'
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="grid max-w-sm gap-2 p-6 text-center">
        <h1 className="font-display text-2xl text-ink-950">{failed ? 'Not completed' : 'All done'}</h1>
        <p className="text-sm text-ink-600">{failed ? 'Your details were not shared. Ask the staff to start the check again if you want to try once more.' : 'Thank you. The form is filling on the staff screen. You can close this page.'}</p>
      </Card>
    </main>
  )
}
