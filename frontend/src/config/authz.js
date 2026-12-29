import {
  MANAGER_ALLOWED_PERMISSIONS,
  ROLES,
  STAFF_ALLOWED_PERMISSIONS,
} from './permissions'

export function isOwnerRole(role) {
  return role === ROLES.BUSINESS_OWNER || role === ROLES.LANDLORD
}

export function capabilityPermissions(role) {
  if (isOwnerRole(role)) return null

  if (role === ROLES.PROPERTY_MANAGER) {
    return MANAGER_ALLOWED_PERMISSIONS
  }

  if (role === ROLES.STAFF) {
    return STAFF_ALLOWED_PERMISSIONS
  }

  return []
}

export function hasRole(user, ...roles) {
  if (!user) return false
  return roles.includes(user.role)
}

export function hasPermission(user, permission) {
  if (!user) return false

  if (isOwnerRole(user.role)) return true

  if (user.role === ROLES.TENANT) return false

  // The list from /auth/me is final, even when empty: no falling back to everything the role could have.
  const granted = user.permissions

  return Array.isArray(granted) ? granted.includes(permission) : false
}

// One permission, or a list of which any one is enough.
export function can(user, permission) {
  return [permission].flat().some((p) => hasPermission(user, p))
}

export function canAccessNavItem(user, item) {
  if (!user) return false

  if (item.roles && !item.roles.includes(user.role)) {
    if (!item.alsoRoles?.includes(user.role)) return false
  }

  if (item.permission) {
    return (
      hasPermission(user, item.permission) ||
      item.alsoRoles?.includes(user.role)
    )
  }

  return true
}

export function canAccessRoute(user, permission, roles) {
  if (!user) return false

  if (roles?.length && !roles.includes(user.role)) return false

  if (permission) return can(user, permission)

  return true
}

export function homePath(role) {
  if (role === ROLES.TENANT) return '/tenant'
  if (role === ROLES.ACCOUNTANT) return '/accounts'
  if (role === ROLES.PLATFORM_ADMIN) return '/admin'

  return '/dashboard'
}