import { useQuery } from '@tanstack/react-query'
import { myPictureApi } from '../../services/apis'

// The address of the signed-in person's picture. `own` says they added it themselves; `isLivePhoto` says it is the
// photo taken when a resident booked, shown until they add their own.
export function useMyPictureInfo(user) {
  const query = useQuery({ queryKey: ['my-picture', user?._id || user?.id], queryFn: myPictureApi.info, enabled: Boolean(user) && !user.support && !user.isSupport, staleTime: 5 * 60 * 1000 })
  const version = query.data?.updatedAt
  return { url: version ? myPictureApi.fileUrl(version) : null, own: Boolean(query.data?.own), isLivePhoto: Boolean(query.data?.isLivePhoto) }
}

export const useMyPicture = (user) => useMyPictureInfo(user).url
