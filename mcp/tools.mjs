import { MAX_SLIDE_BASE64_CHARS, STAGE_LABELS, STAGE_ORDER, day, htmlToText, shapePost } from "./orbit-client.mjs";

/**
 * The tools Orbit exposes to an assistant.
 *
 * Each one returns plain objects, not raw PocketBase records: an assistant
 * reasons better over `stage: "Copy Review"` than over a row with sixteen
 * internal columns, and it keeps ids out of the conversation unless they're
 * needed to act.
 *
 * Descriptions matter more than usual here — they're the only instructions the
 * model gets about when to reach for something, so they say what a tool is
 * *for*, not just what it does.
 */

const text = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });

const CONTENT_EXPAND = "post_type,client,assignee,cycle";

/**
 * A calendar day as Orbit stores it. Rejects the plausible-but-wrong — a model
 * asked for "next Tuesday" will happily invent 2026-02-31, and PocketBase would
 * quietly file it as 3 March.
 */
function stamp(value, field) {
  if (value === "") return ""; // clearing the field
  const d = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error(`${field} must be a real date written as 2026-08-23, not "${value}".`);
  }
  return `${value} 00:00:00Z`;
}

export function buildTools(orbit) {
  return [
    /* ------------------------------------------------------------- context */
    {
      name: "orbit_whoami",
      description:
        "Who this Orbit connection is signed in as, and what they're allowed to do. Call this first if you're unsure whether the user can see or change something.",
      inputSchema: { type: "object", properties: {} },
      handler: async () => {
        await orbit.ready();
        const me = orbit.me;
        return text({
          name: me.full_name,
          username: me.username,
          roles: me.roles,
          position: me.position || null,
          mode: orbit.readOnly ? "read-only" : "read and write",
        });
      },
    },

    {
      name: "orbit_list_clients",
      description:
        "Every client this person can see, with their engagement type and where their current cycle stands. Use it to find the right client before asking about their content.",
      inputSchema: { type: "object", properties: {} },
      handler: async () => {
        const clients = await orbit.list("clients", { sort: "brand_name" });
        const out = [];
        for (const c of clients) {
          const cycle = await orbit.currentCycle(c.id);
          out.push({
            name: c.brand_name,
            id: c.id,
            engagement: c.engagement_type,
            status: c.status,
            current_cycle: cycle ? { label: cycle.label, ends: day(cycle.end_date), quota: cycle.quota_total } : null,
          });
        }
        return text(out);
      },
    },

    {
      name: "orbit_list_team",
      description:
        "Everyone active on the team, with their roles — how you turn a name like \"Shantanu\" into someone work can be assigned to. Reading this is open to any connection, the same as Orbit's Team page.",
      inputSchema: { type: "object", properties: {} },
      handler: async () => {
        const people = await orbit.list("users", { sort: "full_name" });
        return text(
          people
            .filter((p) => p.active)
            .map((p) => ({
              id: p.id,
              name: p.full_name,
              username: p.username,
              roles: p.roles ?? [],
              position: p.position || null,
            })),
        );
      },
    },

    {
      name: "orbit_cycle_status",
      description:
        "How a client's current cycle is going: how many posts are planned, how many have published, how many days are left, and what's still sitting at each stage. This is the tool for 'how are we doing on X this month'.",
      inputSchema: {
        type: "object",
        properties: { client: { type: "string", description: "Brand name or client id" } },
        required: ["client"],
      },
      handler: async ({ client }) => {
        const c = await orbit.findClient(client);
        const cycle = await orbit.currentCycle(c.id);
        if (!cycle) return text(`${c.brand_name} has no cycles yet.`);

        const items = await orbit.list("content_items", {
          filter: `cycle = "${cycle.id}"`,
          sort: "publish_date",
          expand: CONTENT_EXPAND,
        });

        const byStage = {};
        for (const i of items) {
          const label = STAGE_LABELS[i.stage] ?? i.stage;
          byStage[label] = (byStage[label] ?? 0) + 1;
        }

        const end = new Date(cycle.end_date);
        const daysLeft = Math.max(0, Math.ceil((end - new Date()) / 86400000));

        return text({
          client: c.brand_name,
          cycle: cycle.label,
          window: `${day(cycle.start_date)} to ${day(cycle.end_date)}`,
          days_left: daysLeft,
          planned: items.length,
          published: items.filter((i) => i.stage === "published").length,
          quota: cycle.quota_total,
          over_quota: items.length > cycle.quota_total,
          by_stage: byStage,
          upcoming: items
            .filter((i) => i.stage !== "published")
            .slice(0, 10)
            .map(shapePost),
        });
      },
    },

    /* ---------------------------------------------------------- carousel slides */
    {
      name: "orbit_list_carousel_slides",
      description: "List uploaded image slides on one Carousel post in their saved order. Use the returned asset IDs to reorder or verify an upload.",
      inputSchema: {
        type: "object",
        properties: { post_id: { type: "string", description: "Orbit Carousel post record ID" } },
        required: ["post_id"],
      },
      handler: async ({ post_id }) => text(await orbit.listCarouselSlides(post_id)),
    },
    {
      name: "orbit_upload_carousel_slide",
      description: "Upload one real PNG, JPEG or WebP attachment (up to 5 MiB) to an identified Carousel post in Aquilyn Drive. Read the provided file bytes with an available attachment or workspace tool and pass standard base64; never invent or transcribe bytes. Upload each provided file in order, then list slides to confirm. This does not publish or change approvals.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string", description: "Orbit Carousel post record ID" },
          filename: { type: "string", maxLength: 240, description: "Original filename, not a URL or folder path" },
          file_base64: { type: "string", maxLength: MAX_SLIDE_BASE64_CHARS, description: "Actual attached image bytes as standard base64 without a data-URL prefix" },
        },
        required: ["post_id", "filename", "file_base64"],
      },
      handler: async ({ post_id, filename, file_base64 }) =>
        text(await orbit.uploadCarouselSlide(post_id, filename, file_base64)),
    },
    {
      name: "orbit_reorder_carousel_slides",
      description: "Save the order of all current image slides on a Carousel post. Pass every asset ID from orbit_list_carousel_slides exactly once. No files or publishing stages are changed.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string", description: "Orbit Carousel post record ID" },
          slide_ids: { type: "array", minItems: 1, maxItems: 500, items: { type: "string" } },
        },
        required: ["post_id", "slide_ids"],
      },
      handler: async ({ post_id, slide_ids }) => text(await orbit.reorderCarouselSlides(post_id, slide_ids)),
    },

    /* -------------------------------------------------------------- content */
    {
      name: "orbit_list_posts",
      description:
        "Find content posts. Filter by client, stage, or whether they're assigned to the signed-in user. Use it to answer 'what's waiting on me', 'what's in copywriting for X', 'what publishes this week'.",
      inputSchema: {
        type: "object",
        properties: {
          client: { type: "string", description: "Brand name or id (optional)" },
          stage: { type: "string", enum: STAGE_ORDER, description: "Internal stage key (optional)" },
          mine: { type: "boolean", description: "Only posts assigned to me" },
          current_cycle_only: { type: "boolean", description: "Restrict to the client's open cycle (default true when a client is given)" },
          limit: { type: "number", description: "Default 50" },
        },
      },
      handler: async ({ client, stage, mine, current_cycle_only, limit = 50 }) => {
        await orbit.ready();
        const filters = [];

        if (client) {
          const c = await orbit.findClient(client);
          filters.push(`client = "${c.id}"`);
          if (current_cycle_only !== false) {
            const cycle = await orbit.currentCycle(c.id);
            if (cycle) filters.push(`cycle = "${cycle.id}"`);
          }
        }
        if (stage) filters.push(`stage = "${stage}"`);
        if (mine) filters.push(`assignee = "${orbit.me.id}"`);

        const items = await orbit.list("content_items", {
          filter: filters.join(" && ") || undefined,
          sort: "publish_date",
          expand: CONTENT_EXPAND,
        });
        return text(items.slice(0, limit).map(shapePost));
      },
    },

    {
      name: "orbit_get_post",
      description:
        "Everything about one post. Three things to keep apart: `topic` is the one-line name, `brief` is what the team wants from the post, and `copy` is what's been written so far. Read the brief and the client's brand doc before writing anything — the brief is the instruction, the copy is the answer to it.",
      inputSchema: {
        type: "object",
        properties: { post_id: { type: "string" } },
        required: ["post_id"],
      },
      handler: async ({ post_id }) => {
        const rec = await orbit.one("content_items", post_id, { expand: CONTENT_EXPAND });
        return text({
          ...shapePost(rec),
          brief: htmlToText(rec.brief_richtext) || null,
          copy: htmlToText(rec.body_richtext) || null,
          remarks: rec.remarks || null,
          reference_url: rec.reference_url || null,
          priority: rec.priority || null,
        });
      },
    },

    {
      name: "orbit_write_post_copy",
      description:
        "Write the copy on a post. `copy` is the main one — what the post actually says, written however it needs to read. `caption` publishes verbatim and the client sees it. `heading` and `subheading` are the words that go ON the artwork, for the designer. Only the fields you pass are changed. This does not touch the brief: that's the instruction you're answering, not yours to rewrite.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string" },
          copy: { type: "string", description: "What the post says. Plain text or simple HTML; newlines become paragraphs" },
          caption: { type: "string", description: "The caption as it would actually be published" },
          heading: { type: "string", description: "On-asset text — the headline on the design itself" },
          subheading: { type: "string", description: "On-asset text, under the heading" },
          topic: { type: "string", description: "The one-line name for this post — what the board card shows" },
        },
        required: ["post_id"],
      },
      handler: async ({ post_id, heading, subheading, caption, copy, topic }) => {
        const data = {};
        if (heading !== undefined) data.heading = heading;
        if (subheading !== undefined) data.subheading = subheading;
        if (caption !== undefined) data.caption = caption;
        if (topic !== undefined) data.post_concept = topic;
        const body = copy;
        if (body !== undefined) {
          data.body_richtext = /<[a-z][\s\S]*>/i.test(body)
            ? body
            : body
                .split(/\n{2,}/)
                .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
                .join("");
        }
        if (Object.keys(data).length === 0) throw new Error("Nothing to write — pass at least one field.");

        const rec = await orbit.update("content_items", post_id, data);
        return text({ updated: Object.keys(data), post: shapePost(rec) });
      },
    },

    {
      name: "orbit_update_post_plan",
      description:
        "Set the plan on a post: who it's assigned to, when it's internally due, when it goes live, its priority and remarks. Only the fields you pass are changed. Admin and manager connections only — everyone else can read a post and move its stage, but not hand work to someone or move a deadline. For the words on the post use orbit_write_post_copy instead.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string" },
          assignee: { type: "string", description: "Name, username or user id. Pass an empty string to unassign." },
          due_date: { type: "string", description: "YYYY-MM-DD — when it should be internally ready. Empty string clears it." },
          publish_date: { type: "string", description: "YYYY-MM-DD — when it goes live. Deliberately separate from the due date." },
          priority: { type: "string", enum: ["low", "normal", "high"] },
          remarks: { type: "string", description: "Notes for whoever picks it up" },
        },
        required: ["post_id"],
      },
      handler: async ({ post_id, assignee, due_date, publish_date, priority, remarks }) => {
        orbit.assertWritable();
        await orbit.ready();

        // The one place this server decides something Orbit's own rules don't:
        // PocketBase would let the assignee or anyone on the client's team
        // reassign a post, and handing your work to someone else in a chat
        // window is easier to do by accident than it is in the UI.
        if (!orbit.hasRole("admin", "manager")) {
          throw new Error(
            "Only an admin or manager connection can change a post's plan. You can still read the post and move its stage.",
          );
        }

        const data = {};
        let assignedTo = null;
        if (assignee !== undefined) {
          if (String(assignee).trim() === "") {
            data.assignee = "";
          } else {
            const person = await orbit.findPerson(assignee);
            data.assignee = person.id;
            assignedTo = person.full_name;
          }
        }
        if (due_date !== undefined) data.due_date = stamp(due_date, "due_date");
        if (publish_date !== undefined) data.publish_date = stamp(publish_date, "publish_date");
        if (priority !== undefined) data.priority = priority;
        if (remarks !== undefined) data.remarks = remarks;
        if (Object.keys(data).length === 0) throw new Error("Nothing to change — pass at least one field.");

        const rec = await orbit.update("content_items", post_id, data, { expand: CONTENT_EXPAND });

        const out = { updated: Object.keys(data), post: shapePost(rec) };
        if (assignedTo) out.assigned_to = assignedTo;
        if (data.assignee === "") out.assigned_to = null;

        // due_date is "ready internally", publish_date is "live" — the wrong way
        // round is a real mistake and silence about it is worse than a nag
        const due = day(rec.due_date);
        const live = day(rec.publish_date);
        if (due && live && due > live) {
          out.warning = `The due date (${due}) falls after the publish date (${live}), so nothing would be ready in time. Check which you meant.`;
        }
        return text(out);
      },
    },

    {
      name: "orbit_move_post_stage",
      description:
        "Move a post to another stage, e.g. hand copy over by moving it to copy_review. Orbit enforces who may move what, so this fails cleanly if the signed-in user isn't allowed.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string" },
          stage: { type: "string", enum: STAGE_ORDER },
        },
        required: ["post_id", "stage"],
      },
      handler: async ({ post_id, stage }) => {
        const rec = await orbit.update("content_items", post_id, { stage });
        return text({ moved_to: STAGE_LABELS[stage], post: shapePost(rec) });
      },
    },

    {
      name: "orbit_add_comment",
      description:
        "Leave a comment on a post so the decision is recorded where the team will find it. Use this rather than summarising in chat when something was decided.",
      inputSchema: {
        type: "object",
        properties: { post_id: { type: "string" }, body: { type: "string" } },
        required: ["post_id", "body"],
      },
      handler: async ({ post_id, body }) => {
        await orbit.ready();
        const rec = await orbit.create("comments", {
          author: orbit.me.id,
          body,
          content_item: post_id,
        });
        return text({ added: true, comment_id: rec.id });
      },
    },

    /* ----------------------------------------------------------------- docs */
    {
      name: "orbit_search_docs",
      description:
        "Search the knowledge base — SOPs, brand guidelines, client notes. Call this before writing copy for a client so the voice matches their brand doc.",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "Words to match in title, summary or folder" } },
      },
      handler: async ({ query }) => {
        const docs = await orbit.list("docs", { sort: "-updated", expand: "client" });
        const needle = String(query ?? "").trim().toLowerCase();
        const hits = needle
          ? docs.filter((d) =>
              [d.title, d.summary, d.expand?.client?.brand_name, ...(d.tags ?? [])]
                .filter(Boolean)
                .some((f) => String(f).toLowerCase().includes(needle)),
            )
          : docs;
        return text(
          hits.slice(0, 25).map((d) => ({
            id: d.id,
            title: d.title,
            summary: d.summary || null,
            category: d.category,
            folders: d.tags ?? [],
            client: d.expand?.client?.brand_name ?? null,
          })),
        );
      },
    },

    {
      name: "orbit_get_doc",
      description: "Read one knowledge-base document in full, as plain text.",
      inputSchema: {
        type: "object",
        properties: { doc_id: { type: "string" } },
        required: ["doc_id"],
      },
      handler: async ({ doc_id }) => {
        const d = await orbit.one("docs", doc_id, { expand: "client" });
        return text({
          title: d.title,
          summary: d.summary || null,
          client: d.expand?.client?.brand_name ?? null,
          content: htmlToText(d.content),
        });
      },
    },

    /* -------------------------------------------------------------- reports */
    {
      name: "orbit_report",
      description:
        "Delivery numbers across clients for a period: how many posts published, what's still open, and which clients are behind the pace of their cycle. Use it for a weekly or monthly review.",
      inputSchema: {
        type: "object",
        properties: {
          client: { type: "string", description: "Limit to one client (optional)" },
        },
      },
      handler: async ({ client }) => {
        const clients = client ? [await orbit.findClient(client)] : await orbit.list("clients", { sort: "brand_name" });
        const rows = [];

        for (const c of clients) {
          const cycle = await orbit.currentCycle(c.id);
          if (!cycle) continue;
          const items = await orbit.list("content_items", { filter: `cycle = "${cycle.id}"` });
          const published = items.filter((i) => i.stage === "published").length;

          const start = new Date(cycle.start_date);
          const end = new Date(cycle.end_date);
          const total = Math.max(1, Math.round((end - start) / 86400000));
          const elapsed = Math.min(total, Math.max(0, Math.round((new Date() - start) / 86400000)));
          const expected = items.length ? (elapsed / total) * items.length : 0;

          rows.push({
            client: c.brand_name,
            cycle: cycle.label,
            planned: items.length,
            published,
            remaining: items.length - published,
            days_left: Math.max(0, Math.ceil((end - new Date()) / 86400000)),
            // the number worth acting on: publishing lagging the calendar
            behind_pace: published + 0.5 < expected,
          });
        }
        return text(rows);
      },
    },

    {
      name: "orbit_my_work",
      description:
        "What the signed-in user has on: posts assigned to them that aren't published, with anything overdue flagged. The answer to 'what should I do today'.",
      inputSchema: { type: "object", properties: {} },
      handler: async () => {
        await orbit.ready();
        const items = await orbit.list("content_items", {
          filter: `assignee = "${orbit.me.id}" && stage != "published"`,
          sort: "due_date",
          expand: CONTENT_EXPAND,
        });
        const today = new Date().toISOString().slice(0, 10);
        return text(
          items.map((i) => ({
            ...shapePost(i),
            overdue: !!i.due_date && day(i.due_date) < today,
          })),
        );
      },
    },

    /* ------------------------------------------------------------------ crm */
    {
      name: "orbit_list_leads",
      description: "CRM leads with their stage, owner and follow-up date. Admin, manager and sales roles only.",
      inputSchema: {
        type: "object",
        properties: { stage: { type: "string", description: "e.g. new, contacted, qualified, proposal, won, lost" } },
      },
      handler: async ({ stage }) => {
        const leads = await orbit.list("leads", {
          filter: stage ? `stage = "${stage}"` : undefined,
          sort: "follow_up_date",
          expand: "owner",
        });
        return text(
          leads.map((l) => ({
            id: l.id,
            name: l.name,
            stage: l.stage,
            interest: l.interest ?? null,
            contact: l.contact || null,
            owner: l.expand?.owner?.full_name ?? null,
            follow_up: day(l.follow_up_date),
          })),
        );
      },
    },

    {
      name: "orbit_create_lead",
      description:
        "Add a CRM lead. Set a follow-up date — Orbit sends a WhatsApp reminder that morning, and a lead without one gets forgotten.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          contact: { type: "string", description: "Phone or email" },
          stage: { type: "string", description: "Defaults to new" },
          interest: { type: "string", description: "What they were pitched" },
          follow_up_date: { type: "string", description: "YYYY-MM-DD" },
          notes: { type: "string" },
        },
        required: ["name"],
      },
      handler: async ({ name, contact, stage, interest, follow_up_date, notes }) => {
        await orbit.ready();
        const data = { name, stage: stage || "new", owner: orbit.me.id };
        if (contact) data.contact = contact;
        if (interest) data.interest = interest;
        if (notes) data.notes = notes;
        if (follow_up_date) data.follow_up_date = `${follow_up_date} 00:00:00Z`;
        const rec = await orbit.create("leads", data);
        return text({ created: true, lead_id: rec.id, name: rec.name });
      },
    },
  ];
}
