import { useQuery } from '@tanstack/react-query'
import { myPictureApi } from '../../services/apis'

// The address of the signed-in person's picture, and whether they added it themselves. A resident who has not added
// one sees the live photo taken at booking, and `own` is false for it.
export function useMyPictureInfo(user) {
  const query = useQuery({ queryKey: ['my-picture', user?._id || user?.id], queryFn: myPictureApi.info, enabled: Boolean(user) && !user.support && !user.isSupport, staleTime: 5 * 60 * 1000 })
  const version = query.data?.updatedAt
  return { url: version ? myPictureApi.fileUrl(version) : null, own: Boolean(query.data?.own) }
}

export const useMyPicture = (user) => useMyPictureInfo(user).url
