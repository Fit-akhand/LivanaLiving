import { useQuery } from '@tanstack/react-query'
import { myPictureApi } from '../../services/apis'

// The address of the signed-in person's own picture, or null. Everyone has their own.
export function useMyPicture(user) {
  const query = useQuery({ queryKey: ['my-picture', user?._id || user?.id], queryFn: myPictureApi.info, enabled: Boolean(user) && !user.support && !user.isSupport, staleTime: 5 * 60 * 1000 })
  const version = query.data?.updatedAt
  return version ? myPictureApi.fileUrl(version) : null
}
