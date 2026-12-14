import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/auth";
import { RequireAuth, RequireInternal, RequireRole } from "./components/guards";
import ErrorBoundary from "./components/ErrorBoundary";
import Layout from "./components/Layout";
import Login from "./pages/Login";

/**
 * Every screen past the login is loaded on demand.
 *
 * The public pages matter most here: a client opening a portal link on mobile
 * data was downloading the whole operating system — TipTap, dnd-kit, the CRM —
 * to read a list of posts. Splitting by route means they fetch the portal and
 * nothing else, and the team only pays for the editor when they open a doc.
 */
const PublicForm = lazy(() => import("./pages/PublicForm"));
const PublicDoc = lazy(() => import("./pages/PublicDoc"));
const ClientPostReview = lazy(() => import("./pages/ClientPostReview"));
const PostReviewSettings = lazy(() => import("./pages/PostReviewSettings"));
const ClientPortal = lazy(() => import("./pages/ClientPortal"));

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Team = lazy(() => import("./pages/Team"));
const Clients = lazy(() => import("./pages/Clients"));
const ClientDetail = lazy(() => import("./pages/ClientDetail"));
const ClientWizard = lazy(() => import("./pages/ClientWizard"));
const Content = lazy(() => import("./pages/Content"));
const Archive = lazy(() => import("./pages/Archive"));
const Production = lazy(() => import("./pages/Production"));
const ShootDrop = lazy(() => import("./pages/ShootDrop"));
const Files = lazy(() => import("./pages/Files"));
const ContentItem = lazy(() => import("./pages/ContentItem"));
const Projects = lazy(() => import("./pages/Projects"));
const ProjectDetail = lazy(() => import("./pages/ProjectDetail"));
const Calendar = lazy(() => import("./pages/Calendar"));
const Docs = lazy(() => import("./pages/Docs"));
const DocDetail = lazy(() => import("./pages/DocDetail"));
const Reports = lazy(() => import("./pages/Reports"));
const AdAccounts = lazy(() => import("./pages/AdAccounts"));
const Settings = lazy(() => import("./pages/Settings"));
const Crm = lazy(() => import("./pages/Crm"));

/** Deliberately plain — it shows for a few hundred milliseconds at most. */
const Loading = () => (
  <div className="flex min-h-[50vh] items-center justify-center text-sm text-neutral-400">Loading…</div>
);

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              {/* public form page — anyone with the link, no login */}
              <Route path="/f/:formId" element={<PublicForm />} />
              {/* published doc — anyone with the link, no login */}
              <Route path="/d/:docId" element={<PublicDoc />} />
              {/* client portal — the link we send clients, no login */}
              <Route path="/p/:token" element={<ClientPortal />} />
              <Route path="/shoot-drop/:token" element={<ShootDrop />} />
              <Route path="/review/:token" element={<ClientPostReview />} />
              <Route path="/review-archive/:token" element={<ClientPostReview archive />} />
              <Route path="/p/:token/review/:reviewId" element={<ClientPostReview />} />
              <Route element={<RequireAuth />}>
                <Route element={<Layout />}>
                  {/* operating system — walled off from external crm-only users */}
                  <Route element={<RequireInternal />}>
                    <Route index element={<Dashboard />} />
                    <Route path="clients" element={<Clients />} />
                    <Route path="clients/:id" element={<ClientDetail />} />
                    <Route element={<RequireRole roles={["admin", "manager"]} />}>
                      <Route path="clients/new" element={<ClientWizard />} />
                    </Route>
                    <Route path="content" element={<Content />} />
                    <Route path="files" element={<Files />} />
                    <Route path="production" element={<Production />} />
                    <Route path="archive" element={<Archive />} />
                    <Route path="content/:id" element={<ContentItem />} />
                    <Route path="content/:id/review" element={<PostReviewSettings />} />
                    <Route path="projects" element={<Projects />} />
                    <Route path="projects/:id" element={<ProjectDetail />} />
                    <Route path="team" element={<Team />} />
                    {/* calendar: everyone can open it; API rules scope what they see */}
                    <Route path="calendar" element={<Calendar />} />
                    {/* docs: same deal — rules decide which docs land */}
                    <Route path="docs" element={<Docs />} />
                    <Route path="docs/:id" element={<DocDetail />} />
                    <Route element={<RequireRole roles={["admin", "manager"]} />}>
                      <Route path="reports" element={<Reports />} />
                      <Route path="ad-accounts" element={<AdAccounts />} />
                    </Route>
                    <Route element={<RequireRole roles={["admin"]} />}>
                      <Route path="settings" element={<Settings />} />
                    </Route>
                  </Route>
                  {/* CRM — admin, manager, and crm salespeople */}
                  <Route element={<RequireRole roles={["admin", "manager", "crm"]} />}>
                    <Route path="crm" element={<Crm />} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

