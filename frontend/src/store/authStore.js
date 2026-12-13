import { create } from 'zustand'

import { authApi } from '../services/authApi'
import { markSessionFresh } from '../services/apiClient'
import { homePath } from '../config/authz'
import { toast } from './toastStore'
import { queryClient } from '../app/queryClient'

// Sign-in answers carry the person but not their permissions; /auth/me has both, so load it once more.
const withPermissions = async (user) => {
  if (!user || Array.isArray(user.permissions) || user.role === 'BUSINESS_OWNER' || user.role === 'LANDLORD' || user.role === 'TENANT') return user
  try {
    const full = await authApi.me()
    return full && typeof full === 'object' ? full : { ...user, permissions: [] }
  } catch {
    return { ...user, permissions: [] }
  }
}

export const useAuthStore = create((set, get) => ({
  user: null,

  status: 'idle',

  bootstrapped: false,

  setUser: (user) =>
    set({
      user,
      status: user ? 'authenticated' : 'anonymous',
    }),

  bootstrap: async () => {
    if (get().bootstrapped) return get().user

    set({ status: 'loading' })

    try {
      const user = await authApi.me()

      if (!user || typeof user !== 'object') {
        set({
          user: null,
          status: 'anonymous',
          bootstrapped: true,
        })

        return null
      }

      set({
        user,
        status: 'authenticated',
        bootstrapped: true,
      })

      return user
    } catch {
      set({
        user: null,
        status: 'anonymous',
        bootstrapped: true,
      })

      return null
    }
  },

  login: async (payload) => {
    const user = await withPermissions(await authApi.login(payload))
    markSessionFresh()

    set({
      user,
      status: 'authenticated',
      bootstrapped: true,
    })

    return user
  },

  loginDemo: async (role) => {
    const user = await withPermissions(await authApi.demo(role))
    markSessionFresh()

    set({
      user,
      status: 'authenticated',
      bootstrapped: true,
    })

    return user
  },

  logout: async () => {
    try {
      await authApi.logout()
    } catch {
      // Cookie may already be gone.
    }

    queryClient.clear()

    set({
      user: null,
      status: 'anonymous',
      bootstrapped: true,
    })

    toast.info('You have been signed out.')
  },

  home: () => homePath(get().user?.role),
}))