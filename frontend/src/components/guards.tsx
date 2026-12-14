import { Navigate, Outlet, useLocation } from "react-router-dom";
import { hasRole, isCrmOnly, useAuth } from "../lib/auth";
import type { Role } from "../lib/types";

export function RequireAuth() {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />;
  }
  return <Outlet />;
}

export function RequireRole({ roles }: { roles: Role[] }) {
  const { user } = useAuth();
  if (!hasRole(user, ...roles)) {
    return <Navigate to={isCrmOnly(user) ? "/crm" : "/"} replace />;
  }
  return <Outlet />;
}

// The operating-system wall: external crm-only users can't reach internal
// routes — they're bounced to their CRM home.
export function RequireInternal() {
  const { user } = useAuth();
  if (isCrmOnly(user)) {
    return <Navigate to="/crm" replace />;
  }
  return <Outlet />;
}
