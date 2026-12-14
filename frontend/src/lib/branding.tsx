import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiUrl } from "./pb";

const DEFAULT_WORKSPACE_NAME = "Orbit Workspace";
export const DEFAULT_ORBIT_MARK = "/orbit-logo-orange.png";

interface Branding {
  workspaceName: string;
  logoPath: string;
  letterhead: {
    logoPath: string;
    legalName: string;
    registration: string;
    taxLabel: string;
    address: string;
    phone: string;
    email: string;
    website: string;
  };
}

export const DEFAULT_BRANDING: Branding = {
  workspaceName: DEFAULT_WORKSPACE_NAME,
  logoPath: DEFAULT_ORBIT_MARK,
  letterhead: { logoPath: "", legalName: "", registration: "", taxLabel: "", address: "", phone: "", email: "", website: "" },
};

const BrandContext = createContext(DEFAULT_BRANDING);

function display(value: unknown, limit: number) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, limit) : "";
}

function safeLogo(value: unknown) {
  const path = display(value, 180);
  return /^\/(?:[\w-]+\/)*[\w.-]+\.(?:png|svg|jpe?g|webp)$/i.test(path) ? path : "";
}
export function normalizeBranding(payload?: Partial<Branding> | null): Branding {
  const logo = safeLogo(payload?.logoPath);
  const letterhead = payload?.letterhead;
  return {
    workspaceName: display(payload?.workspaceName, 80) || DEFAULT_WORKSPACE_NAME,
    logoPath: logo || DEFAULT_ORBIT_MARK,
    letterhead: {
      logoPath: safeLogo(letterhead?.logoPath),
      legalName: display(letterhead?.legalName, 120),
      registration: display(letterhead?.registration, 160),
      taxLabel: display(letterhead?.taxLabel, 160),
      address: display(letterhead?.address, 300),
      phone: display(letterhead?.phone, 60),
      email: display(letterhead?.email, 120),
      website: display(letterhead?.website, 150),
    },
  };
}

export function WorkspaceBrandProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState(DEFAULT_BRANDING);

  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl("/api/orbit/branding"), {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (!controller.signal.aborted) setBranding(normalizeBranding(payload)); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    document.title = branding.workspaceName === DEFAULT_WORKSPACE_NAME ? "Orbit" : `Orbit · ${branding.workspaceName}`;
  }, [branding.workspaceName]);

  return <BrandContext.Provider value={branding}>{children}</BrandContext.Provider>;
}

export function useWorkspaceBrand() {
  return useContext(BrandContext);
}
