import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { pb } from "./pb";
import { INTERNAL_ROLES, type Role, type UserRecord } from "./types";

interface AuthContextValue {
  user: UserRecord | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserRecord | null>(
    () => (pb.authStore.record as unknown as UserRecord) ?? null,
  );

  useEffect(() => {
    const unsubscribe = pb.authStore.onChange(() => {
      setUser((pb.authStore.record as unknown as UserRecord) ?? null);
    });

    // Revalidate the persisted token on load; a stale/revoked one logs out.
    if (pb.authStore.isValid) {
      pb.collection("users")
        .authRefresh()
        .catch(() => pb.authStore.clear());
    }

    return unsubscribe;
  }, []);

  const login = async (username: string, password: string) => {
    const res = await pb.collection("users").authWithPassword(username, password);
    if ((res.record as unknown as UserRecord).active === false) {
      pb.authStore.clear();
      throw new Error("This account is deactivated. Ask an admin to re-enable it.");
    }
  };

  const logout = () => pb.authStore.clear();

  return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export function hasRole(user: UserRecord | null, ...roles: Role[]): boolean {
  return !!user && roles.some((r) => user.roles?.includes(r));
}

// Holds at least one operating-system role (can see internal work).
export function hasInternalRole(user: UserRecord | null): boolean {
  return hasRole(user, ...INTERNAL_ROLES);
}

// An external salesperson: CRM access only, walled off from the whole OS.
export function isCrmOnly(user: UserRecord | null): boolean {
  return hasRole(user, "crm") && !hasInternalRole(user);
}
