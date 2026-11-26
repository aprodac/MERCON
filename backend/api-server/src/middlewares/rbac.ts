import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth';
import { prisma } from '../db';
import { getEnabledModules, isFeatureEnabled } from '../controllers/settingsController';
import type { FeatureKey } from '@mercon/shared-types';
import { hasPermission } from '../config/permissions';

/**
 * Express middleware to enforce granular permissions (e.g. 'quotations.edit', 'users.manage').
 * Superadmins (the isSuperAdmin flag) bypass specific permission checks.
 */
export const requirePermission = (permissionKey: string) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'User not authenticated or role missing' },
      });
    }

    // Superadmin is the isSuperAdmin flag on an Admin, never a role (CLAUDE.md "exactly three roles").
    const isSuperAdminUser = (req.user as any).isSuperAdmin === true;

    if (isSuperAdminUser || hasPermission(req.user.role, permissionKey)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: `Access denied: permission "${permissionKey}" required`,
      },
    });
  };
};

/**
 * Backward-compatible role check middleware.
 */
export const authorizeRoles = (...allowedRoles: string[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'User not authenticated or role missing' } });
    }

    const roleLower = String(req.user.role || '').toLowerCase();
    const isSuperAdminUser = (req.user as any).isSuperAdmin === true;
    const allowedLower = allowedRoles.map((r) => r.toLowerCase());

    const isAllowed = allowedLower.includes(roleLower) || (isSuperAdminUser && allowedLower.includes('admin'));

    if (!isAllowed) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied: insufficient permissions' } });
    }

    next();
  };
};

/**
 * Re-reads the isSuperAdmin flag from the database on every request rather than trusting
 * the JWT — revoking the flag must take effect immediately.
 */
export const requireSuperAdmin = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user?.id) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'User not authenticated' } });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { isSuperAdmin: true, isActive: true } });
    if (!user || !user.isActive || !user.isSuperAdmin) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Superadmin access required' } });
    }
    next();
  } catch (error) {
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to verify superadmin status' } });
  }
};

/**
 * Gates an optional module's routes on this deployment's enabledModules list.
 */
export const requireModuleEnabled = (moduleKey: string) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if ((req.user as any)?.isSuperAdmin === true) {
        return next();
      }

      const enabled = await getEnabledModules();
      if (!enabled.has(moduleKey)) {
        return res.status(403).json({ success: false, error: { code: 'MODULE_DISABLED', message: `The "${moduleKey}" module is not enabled on this deployment` } });
      }
      next();
    } catch (error) {
      return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to verify module status' } });
    }
  };
};

/**
 * Gates routes on a feature (a switch inside a module, FEATURE_KEYS in shared-types). Superadmins pass,
 * as with modules. `publicNotFound`: for public pages (no user), answer 404 as for an unknown link.
 */
export const requireFeatureEnabled = (feature: FeatureKey, opts: { publicNotFound?: boolean } = {}) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if ((req.user as any)?.isSuperAdmin === true) return next();
      if (await isFeatureEnabled(feature)) return next();
      if (opts.publicNotFound) {
        return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'This link is not available.' } });
      }
      return res.status(403).json({ success: false, error: { code: 'FEATURE_DISABLED', message: `This feature (${feature}) is switched off for this company.` } });
    } catch {
      return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to verify feature status' } });
    }
  };
};
