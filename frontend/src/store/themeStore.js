import { create } from 'zustand'

const KEY = 'livana-theme'

const readStored = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

const apply = (theme, animate) => {
  const root = document.documentElement
  if (animate) {
    root.classList.add('theme-transition')
    window.setTimeout(() => root.classList.remove('theme-transition'), 400)
  }
  root.setAttribute('data-theme', theme)
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#090e1e' : '#ffffff')
}

export const useThemeStore = create((set, get) => ({
  // Light unless this person has chosen otherwise with the switch.
  theme: readStored() || 'light',
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme)
    } catch {
      /* storage unavailable */
    }
    apply(theme, true)
    set({ theme })
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}))

apply(useThemeStore.getState().theme, false)
