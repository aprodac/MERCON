import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { UserRole } from '@mercon/shared-types';
import { authStore } from '@/store/authStore';

interface RequireRoleProps {
  roles: UserRole[];
  children: ReactNode;
}

export default function RequireRole({ roles, children }: RequireRoleProps) {
  const user = authStore.getUser();

  // Superadmin is the isSuperAdmin flag on an Admin, never a role; superadmin-only pages use <RequireSuperAdmin>.
  const isSuperAdmin = (user as any)?.isSuperAdmin === true;
  const isAllowed = user?.role ? (roles.includes(user.role) || (isSuperAdmin && roles.includes('Admin'))) : false;

  if (!user || !user.role || !isAllowed) {
    // Redirect to dashboard if they don't have permission
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
