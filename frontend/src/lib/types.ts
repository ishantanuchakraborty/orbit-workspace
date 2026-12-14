export type Role = "admin" | "manager" | "smm" | "copywriter" | "designer" | "editor" | "crm";

// Stored value → display label. "smm" is stored short on purpose: rules use
// the `~` contains operator, so "social_media_manager" would false-match
// `roles ~ "manager"`.
export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  manager: "Manager",
  smm: "Social Media Manager",
  copywriter: "Copywriter",
  designer: "Designer",
  editor: "Video Editor",
  crm: "CRM Sales",
};

export const ALL_ROLES = Object.keys(ROLE_LABELS) as Role[];

// The operating-system roles. "crm" is deliberately excluded — a crm-only user
// is walled off from all internal work (clients, content, projects, team).
export const INTERNAL_ROLES: Role[] = ["admin", "manager", "smm", "copywriter", "designer", "editor"];

export interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  roles: Role[];
  position?: string;
  whatsapp_number?: string;
  email?: string;
  active: boolean;
  created: string;
  updated: string;
}

export type EngagementType = "retainer" | "project" | "both";
export type CycleType = "calendar_monthly" | "date_to_date" | "rolling_30" | "project_based";
export type ClientStatus = "active" | "paused" | "churned";

export const ENGAGEMENT_LABELS: Record<EngagementType, string> = {
  retainer: "Retainer",
  project: "Project",
  both: "Retainer + Project",
};

export const CYCLE_TYPE_LABELS: Record<CycleType, string> = {
  calendar_monthly: "Calendar month",
  date_to_date: "Date to date",
  rolling_30: "Rolling 30 days",
  project_based: "Project based",
};

export interface ClientRecord {
  archived_at?: string;
  id: string;
  brand_name: string;
  engagement_type: EngagementType;
  cycle_type?: CycleType | "";
  cycle_anchor_day?: number;
  account_owner?: string;
  assigned_team: string[];
  status: ClientStatus;
  notes?: string;
  created: string;
  expand?: {
    account_owner?: UserRecord;
    assigned_team?: UserRecord[];
  };
}

export interface PostTypeRecord {
  id: string;
  name: string;
  brief_template: string;
  active: boolean;
}

export interface DeliverableRecord {
  id: string;
  client: string;
  post_type: string;
  quantity: number;
  expand?: { post_type?: PostTypeRecord };
}

export type CycleStatus = "upcoming" | "active" | "closed";

export interface CycleRecord {
  id: string;
  client: string;
  start_date: string;
  end_date: string;
  label: string;
  status: CycleStatus;
  quota_total: number;
  expand?: { client?: ClientRecord };
}

export interface TimeOffRecord {
  id: string;
  user: string;
  start_date: string;
  end_date: string;
  reason: string;
  expand?: { user?: UserRecord };
}

export type Stage =
  | "concept"
  | "copywriting"
  | "copy_review"
  | "design"
  | "final_review"
  | "ready"
  | "scheduled"
  | "published";

export const STAGE_LABELS: Record<Stage, string> = {
  concept: "Concept",
  copywriting: "Copywriting",
  copy_review: "Copy Review",
  design: "Design/Edit",
  final_review: "Final Review",
  ready: "Ready",
  scheduled: "Scheduled",
  published: "Published",
};

export const STAGE_ORDER = Object.keys(STAGE_LABELS) as Stage[];

export type ProjectStatus = "planning" | "active" | "on_hold" | "done";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  done: "Done",
};

export interface ProjectRecord {
  id: string;
  client: string;
  name: string;
  description: string;
  status: ProjectStatus;
  start_date: string;
  target_end_date: string;
  created: string;
  expand?: { client?: ClientRecord };
}

export type TaskStatus = "todo" | "in_progress" | "review" | "done";

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
};

export interface ProjectTaskRecord {
  id: string;
  project: string;
  milestone: string;
  title: string;
  description: string;
  assignee: string;
  status: TaskStatus;
  due_date: string;
  created: string;
  expand?: { assignee?: UserRecord; project?: ProjectRecord };
}

// ---- CRM ------------------------------------------------------------------
export type LeadStage = "new" | "contacted" | "qualified" | "proposal" | "won" | "lost";

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
};

export const LEAD_STAGE_ORDER = Object.keys(LEAD_STAGE_LABELS) as LeadStage[];

// The services Aquilyn pitches — the lead's interest. Edit here to change the
// dropdown (keep in sync with the `leads.interest` values in the migration and
// SERVICE_LABELS in pb_hooks/orbit_lib.js).
export type LeadService =
  | "social_media" | "paid_ads" | "seo" | "branding" | "video"
  | "website" | "web_app" | "mobile_app" | "wubble" | "other";

export const LEAD_SERVICE_LABELS: Record<LeadService, string> = {
  social_media: "Social Media Management",
  paid_ads: "Paid Ads (Meta / Google)",
  seo: "SEO",
  branding: "Branding & Design",
  video: "Video Production",
  website: "Website",
  web_app: "Web App",
  mobile_app: "Mobile App",
  wubble: "Wubble (WhatsApp CRM)",
  other: "Other",
};

export const LEAD_SERVICES = Object.keys(LEAD_SERVICE_LABELS) as LeadService[];

// A lead's category = which pipeline it belongs to. "crm" is the sales
// pipeline; acs/wubble are SaaS product-request pipelines fed by forms.
export type LeadCategory = "crm" | "acs" | "wubble";

export const LEAD_CATEGORY_LABELS: Record<LeadCategory, string> = {
  crm: "CRM",
  acs: "ACS",
  wubble: "Wubble",
};

export interface LeadRecord {
  id: string;
  name: string;
  owner: string;
  contact: string;
  interest: LeadService[];
  stage: LeadStage;
  category: LeadCategory | "";
  follow_up_date: string;
  notes: string;
  source_form: string; // set when the lead arrived via a form submission
  created: string;
  updated: string;
  expand?: { owner?: UserRecord; source_form?: FormRecord };
}

// Where a form's submissions go. "none" = collect only, no lead.
export type FormDestination = "crm" | "acs" | "wubble" | "none";

export const FORM_DESTINATION_LABELS: Record<FormDestination, string> = {
  crm: "CRM — sales leads",
  acs: "ACS — product requests",
  wubble: "Wubble — product requests",
  none: "Just collect (no lead)",
};

export type FormFieldType = "short" | "paragraph" | "dropdown" | "multi" | "yesno";

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  short: "Short answer",
  paragraph: "Paragraph",
  dropdown: "Dropdown",
  multi: "Multiple choice",
  yesno: "Yes / No",
};

export interface FormFieldDef {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options?: string[]; // dropdown / multi
}

export interface FormRecord {
  id: string;
  title: string;
  description: string;
  fields: FormFieldDef[];
  published: boolean;
  destination: FormDestination;
  created: string;
  updated: string;
}

export interface FormSubmissionRecord {
  id: string;
  form: string;
  name: string;
  contact: string;
  answers: { label: string; value: string }[];
  lead: string;
  created: string;
}

// Docs ----------------------------------------------------------------------
export type DocCategory = "sop" | "brand" | "client_notes" | "process" | "other";

export const DOC_CATEGORY_LABELS: Record<DocCategory, string> = {
  sop: "SOP",
  brand: "Brand guidelines",
  client_notes: "Client notes",
  process: "Process",
  other: "Other",
};

// The base audience, tightest → widest. `shared_with` (named people) and
// `published` (link sharing) stack on top of whichever level is set, so a doc
// can be "only me" plus two colleagues plus a public link all at once.
export type DocVisibility = "private" | "admin" | "managers" | "smm" | "internal";

export const DOC_VISIBILITY_LABELS: Record<DocVisibility, string> = {
  private: "Only me",
  admin: "Admins only",
  managers: "Admins & managers",
  smm: "Admins, managers & SMMs",
  internal: "Everyone on the team",
};

export interface DocFolderRecord {
  id: string;
  client: string;
  name: string;
}

export interface DocRecord {
  id: string;
  title: string;
  content: string;
  summary: string;
  category: DocCategory;
  client: string;
  folder?: string;
  owner: string;
  visibility: DocVisibility; // base audience
  shared_with: string[]; // named people, on top of the base audience
  published: boolean; // link sharing, on top of the base audience
  tags: string[]; // legacy tags — a "/" nests, e.g. "Clients/Northwind Solar"
  images: string[]; // filenames uploaded from the editor, referenced by the HTML
  created: string;
  updated: string;
  expand?: { owner?: UserRecord; client?: ClientRecord; shared_with?: UserRecord[]; folder?: DocFolderRecord };
}

// Aquilyn Drive ---------------------------------------------------------------
export interface DriveAssetRecord {
  id: string;
  drive_file_id: string;
  name: string;
  size: number;
  mime_type: string;
  carousel_position?: number;
  folder_id: string;
  content_item: string;
  project_task: string;
  uploaded_by: string;
  share_url: string;
  published_at: string;
  created: string;
  expand?: { uploaded_by?: UserRecord };
}

export interface DriveFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export type MeetingType = "client" | "lead" | "cold" | "internal" | "other";

export const MEETING_TYPE_LABELS: Record<MeetingType, string> = {
  client: "Client",
  lead: "CRM lead",
  cold: "Cold discovery",
  internal: "Internal",
  other: "Other",
};

export interface MeetingRecord {
  id: string;
  title: string;
  owner: string;
  start: string;
  end: string;
  all_day: boolean;
  location: string;
  notes: string;
  meeting_type: MeetingType;
  with_name: string; // fallback label for cold/manual meetings
  client: string; // linked client (phase 2)
  lead: string; // linked CRM lead (phase 2)
  shared_with: string[];
  created: string;
  updated: string;
  expand?: {
    owner?: UserRecord;
    shared_with?: UserRecord[];
    client?: ClientRecord;
    lead?: LeadRecord;
  };
}

export interface AdAccountRecord {
  id: string;
  meta_account_id: string;
  name: string;
  client: string;
  account_status: string;
  disable_reason: string;
  currency: string;
  amount_spent: number; // minor units
  spend_cap: number; // minor units
  api_balance: number; // minor units
  business_id: string;
  business_name: string;
  manual_balance: number; // minor units
  manual_balance_at: string;
  is_tracked: boolean;
  notes: string;
  last_synced_at: string;
  created: string;
  updated: string;
  expand?: { client?: ClientRecord };
}

export interface NotificationRecord {
  id: string;
  user: string;
  message: string;
  link: string;
  read: boolean;
  created: string;
}

export type Platform = "instagram" | "facebook" | "youtube" | "linkedin";
export type Priority = "low" | "normal" | "high";

export interface ContentItemRecord {
  archived_at?: string;
  id: string;
  client: string;
  cycle: string;
  post_type: string;
  post_concept: string;
  stage: Stage;
  assignee: string;
  due_date: string;
  publish_date: string;
  platform: Platform[];
  priority: Priority | "";
  heading: string; // on-asset text — the words that go ON the artwork
  subheading: string;
  brief_richtext: string; // the direction: what we want, written by SMM/manager
  body_richtext: string; // the copy: what we're saying, written by the copywriter
  caption: string;
  reference_url: string;
  reference_file: string;
  remarks: string;
  is_extra: boolean;
  created: string;
  updated: string;
  expand?: {
    post_type?: PostTypeRecord;
    assignee?: UserRecord;
    client?: ClientRecord;
    cycle?: CycleRecord;
  };
}
