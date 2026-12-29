import { useQuery } from '@tanstack/react-query'
import { queryClient } from '../app/queryClient'
import { appStatusApi } from '../services/apis'

const KEY = ['app-status']
// On, view only or paused, and whether bookings and online payments are open. Asked again every minute.
export const useAppStatus = () => useQuery({ queryKey: KEY, queryFn: appStatusApi.get, staleTime: 30000, refetchInterval: 60000, refetchOnWindowFocus: true, retry: false }).data
// A refused request says at once what the app is set to.
export const heardStatus = (state) => {
  if (state === 'OFF') return queryClient.invalidateQueries({ queryKey: KEY })
  return queryClient.setQueryData(KEY, (old) => (old?.mode === state ? old : { bookings: true, onlinePayments: true, ...old, mode: state }))
}
