import PocketBase from "pocketbase";

/**
 * Orbit, as seen by one person.
 *
 * The server signs in with a real Orbit account rather than an admin key, so
 * every rule the app already enforces applies unchanged — a designer asking
 * Claude about a client they're not on gets the same empty list they'd get in
 * the UI. There is no second permission model to keep in sync, and a leaked
 * config grants exactly what that person could do anyway.
 */
export const MAX_SLIDE_BYTES = 5 * 1024 * 1024;
export const MAX_SLIDE_BASE64_CHARS = 4 * Math.ceil(MAX_SLIDE_BYTES / 3);

function carouselImageType(mime, name) {
  const type = String(mime || "").toLowerCase();
  return /^image\/(?:png|jpeg|webp)$/.test(type) ||
    ((!type || type === "application/octet-stream") && /\.(?:png|jpe?g|webp)$/i.test(name));
}

function slideBytes(filename, base64) {
  if (typeof filename !== "string" || !filename.trim() || filename.length > 240 ||
      /[\\/\u0000-\u001f\u007f]/.test(filename)) {
    throw new Error("Use a filename with no folder path.");
  }
  if (typeof base64 !== "string" || !base64 || base64.length > MAX_SLIDE_BASE64_CHARS) {
    throw new Error("Provide the actual image bytes in base64. Each slide must be 5 MiB or smaller.");
  }
  if (base64.length % 4 || /[^A-Za-z0-9+/=]/.test(base64) ||
      base64.slice(0, -2).includes("=")) {
    throw new Error("Use standard base64 image bytes, not a data URL, link, or file path.");
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > MAX_SLIDE_BYTES || bytes.toString("base64") !== base64) {
    throw new Error("The image bytes are invalid or larger than 5 MiB.");
  }
  const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const jpg = bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (png && /\.png$/i.test(filename)) return { bytes, mimeType: "image/png" };
  if (jpg && /\.jpe?g$/i.test(filename)) return { bytes, mimeType: "image/jpeg" };
  if (webp && /\.webp$/i.test(filename)) return { bytes, mimeType: "image/webp" };
  throw new Error("The slide must be a PNG, JPEG or WebP image with a matching extension.");
}

export class Orbit {
  constructor({ url, username, password, readOnly = false }) {
    if (!url) throw new Error("ORBIT_URL is not set.");
    if (!username || !password) throw new Error("ORBIT_USERNAME and ORBIT_PASSWORD are required.");
    this.pb = new PocketBase(url);
    this.pb.autoCancellation(false);
    this.username = username;
    this.password = password;
    this.readOnly = readOnly;
  }

  /** Tokens expire; re-authenticate rather than making the caller care. */
  async ready() {
    if (this.pb.authStore.isValid) return;
    await this.pb.collection("users").authWithPassword(this.username, this.password);
  }

  get me() {
    return this.pb.authStore.record;
  }

  hasRole(...roles) {
    const mine = this.me?.roles ?? [];
    return roles.some((r) => mine.includes(r));
  }

  /** Guards every mutating tool. */
  assertWritable() {
    if (this.readOnly) {
      // deliberately doesn't name an env var: read-only comes from the local
      // config in one transport and from the connection token in the other
      throw new Error("This Orbit connection is read-only, so nothing was changed. Ask an admin for a read/write connection.");
    }
  }

  async list(collection, options = {}) {
    await this.ready();
    return this.pb.collection(collection).getFullList(options);
  }

  async one(collection, id, options = {}) {
    await this.ready();
    return this.pb.collection(collection).getOne(id, options);
  }

  async update(collection, id, data, options = {}) {
    this.assertWritable();
    await this.ready();
    return this.pb.collection(collection).update(id, data, options);
  }

  async create(collection, data) {
    this.assertWritable();
    await this.ready();
    return this.pb.collection(collection).create(data);
  }

  async send(path, options) {
    await this.ready();
    return this.pb.send(path, options);
  }

  async carousel(postId) {
    const item = await this.one("content_items", postId, { expand: "post_type" });
    if (item.expand?.post_type?.name?.trim().toLowerCase() !== "carousel") {
      throw new Error("Pick an Orbit post whose type is Carousel.");
    }
    return item;
  }

  async listCarouselSlides(postId) {
    const item = await this.carousel(postId);
    const files = await this.list("drive_assets", {
      filter: this.pb.filter("content_item = {:id}", { id: item.id }),
      fields: "id,name,mime_type,size,created,carousel_position",
    });
    return files
      .filter((a) => carouselImageType(a.mime_type, a.name))
      .sort((a, b) => ((a.carousel_position || Infinity) - (b.carousel_position || Infinity)) ||
        a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
      .map((a, i) => ({ asset_id: a.id, slide: i + 1, filename: a.name, bytes: a.size }));
  }

  async uploadCarouselSlide(postId, filename, base64) {
    this.assertWritable();
    const { bytes, mimeType } = slideBytes(filename, base64);
    const item = await this.carousel(postId);
    if (!this.hasRole("admin", "manager", "smm", "designer", "editor")) {
      throw new Error("Your Orbit role can't upload carousel slides.");
    }
    const { suggested } = await this.send("/api/orbit/drive/folders", {
      method: "GET", query: { content_item: item.id },
    });
    const { url, r2Key } = await this.send("/api/orbit/drive/presign", {
      method: "POST", body: { content_item: item.id, name: filename, mimeType },
    });
    // Only follow the URL supplied by Orbit's configured Drive; never accept
    // an arbitrary URL from a tool caller or follow storage redirects.
    const target = new URL(url);
    const upstream = new URL(this.pb.baseURL);
    const local = ["127.0.0.1", "localhost", "[::1]"];
    if (target.username || target.password || (target.protocol !== "https:" &&
        !(target.protocol === "http:" && local.includes(target.hostname) && local.includes(upstream.hostname)))) {
      throw new Error("Drive returned an invalid upload URL.");
    }
    let uploaded;
    try {
      uploaded = await fetch(target, {
        method: "PUT", headers: { "Content-Type": mimeType }, body: bytes,
        redirect: "error", signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new Error("The file could not reach Aquilyn Drive. No slide was added to this post.");
    }
    if (!uploaded.ok) throw new Error(`Drive rejected the image upload (${uploaded.status}).`);
    const { asset } = await this.send("/api/orbit/drive/confirm", {
      method: "POST",
      body: { content_item: item.id, name: filename, mimeType, r2Key, folderName: suggested },
    });
    return { post_id: item.id, asset_id: asset.id, filename };
  }

  async reorderCarouselSlides(postId, ids) {
    this.assertWritable();
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 ||
        ids.some((id) => typeof id !== "string" || !id)) {
      throw new Error("Provide the entire ordered list of slide asset IDs.");
    }
    await this.send(`/api/orbit/drive/carousel-order/${encodeURIComponent(postId)}`, {
      method: "PUT", body: { ids },
    });
    return this.listCarouselSlides(postId);
  }

  /** Resolves "Northwind Solar" to a client record — people say names, not ids. */
  async findClient(nameOrId) {
    const needle = String(nameOrId ?? "").trim();
    if (!needle) throw new Error("Which client? Give a brand name or id.");

    const clients = await this.list("clients", { sort: "brand_name" });
    const byId = clients.find((c) => c.id === needle);
    if (byId) return byId;

    const lower = needle.toLowerCase();
    const exact = clients.find((c) => c.brand_name.toLowerCase() === lower);
    if (exact) return exact;

    const partial = clients.filter((c) => c.brand_name.toLowerCase().includes(lower));
    if (partial.length === 1) return partial[0];
    if (partial.length > 1) {
      throw new Error(`"${needle}" matches several clients: ${partial.map((c) => c.brand_name).join(", ")}. Be more specific.`);
    }
    throw new Error(
      `No client called "${needle}". You can see: ${clients.map((c) => c.brand_name).join(", ") || "(none)"}`,
    );
  }

  /**
   * Resolves "Shantanu" to a user record — work gets handed to a person, not to
   * an id. Deactivated people are named rather than silently skipped: "no one
   * called that" would send the caller looking for a typo that isn't there.
   */
  async findPerson(nameOrId) {
    const needle = String(nameOrId ?? "").trim();
    if (!needle) throw new Error("Which person? Give a name or a user id.");

    const people = await this.list("users", { sort: "full_name" });
    const lower = needle.toLowerCase();

    const exact =
      people.find((p) => p.id === needle) ??
      people.find((p) => String(p.username).toLowerCase() === lower) ??
      people.find((p) => String(p.full_name).toLowerCase() === lower);
    if (exact) {
      if (!exact.active) throw new Error(`${exact.full_name} is deactivated, so nothing can be assigned to them.`);
      return exact;
    }

    const live = people.filter((p) => p.active);
    const partial = live.filter((p) => String(p.full_name).toLowerCase().includes(lower));
    if (partial.length === 1) return partial[0];
    if (partial.length > 1) {
      throw new Error(
        `"${needle}" matches several people: ${partial.map((p) => p.full_name).join(", ")}. Be more specific.`,
      );
    }
    throw new Error(`No one called "${needle}". The team is: ${live.map((p) => p.full_name).join(", ") || "(none)"}`);
  }

  /** The cycle a client is in now, or their most recent one. */
  async currentCycle(clientId) {
    const cycles = await this.list("cycles", {
      filter: `client = "${clientId}"`,
      sort: "-start_date",
    });
    return cycles.find((c) => c.status === "active") ?? cycles[0] ?? null;
  }
}

/* ----------------------------------------------------------------- shaping */

// Orbit's internal stage names read like jargon out of context; these are what
// a person would say.
export const STAGE_LABELS = {
  concept: "Concept",
  copywriting: "Copywriting",
  copy_review: "Copy Review",
  design: "Design/Edit",
  final_review: "Final Review",
  ready: "Ready",
  scheduled: "Scheduled",
  published: "Published",
};

export const STAGE_ORDER = Object.keys(STAGE_LABELS);

export const day = (d) => (d ? String(d).slice(0, 10) : null);

/** Strips a content item down to what's useful in a conversation. */
export function shapePost(rec) {
  return {
    id: rec.id,
    type: rec.expand?.post_type?.name ?? null,
    client: rec.expand?.client?.brand_name ?? null,
    stage: STAGE_LABELS[rec.stage] ?? rec.stage,
    concept: rec.post_concept || null,
    heading: rec.heading || null,
    subheading: rec.subheading || null,
    caption: rec.caption || null,
    platforms: rec.platform ?? [],
    due_date: day(rec.due_date),
    publish_date: day(rec.publish_date),
    assignee: rec.expand?.assignee?.full_name ?? null,
    is_extra: !!rec.is_extra,
    cycle: rec.expand?.cycle?.label ?? null,
  };
}

/** Turns TipTap HTML into something readable in a chat window. */
export function htmlToText(html) {
  return String(html ?? "")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
