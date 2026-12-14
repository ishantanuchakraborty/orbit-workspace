import { AwsClient } from "aws4fetch";
import { validPlacement } from "./placement.mjs";

const segment = (part) => encodeURIComponent(part).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const inlineTypes = /^(image\/(?:jpeg|png|webp|gif|avif)|audio\/(?:mpeg|ogg|wav)|video\/(?:mp4|webm|ogg))$/i;

export function createR2Store({ endpoint, bucket, prefix, accessKeyId, secretAccessKey, fetchImpl = fetch }) {
  // No per-request bucket, endpoint or prefix. Even the adapter never reads
  // user-supplied object keys: paths use constrained Orbit record IDs and its own random IDs.
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 0 });
  function path(kind, id, placement) {
    if (!/^(?:staging|files)$/.test(kind) || !/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid object identifier");
    if (placement != null && (kind !== "files" || !validPlacement(placement))) throw new Error("Invalid object placement");
    return [prefix, kind, placement, id].filter(Boolean).flatMap((part) => part.split("/")).map(segment).join("/");
  }
  function obj(kind, id, placement) {
    return new URL(endpoint + "/" + segment(bucket) + "/" + path(kind, id, placement));
  }
  async function signedFetch(url, method, headers = {}) {
    const req = await aws.sign(url.toString(), { method, headers, aws: { allHeaders: true } });
    return await fetchImpl(req, { signal: AbortSignal.timeout(25_000), redirect: "error" });
  }
  async function head(kind, id, placement) {
    const reply = await signedFetch(obj(kind, id, placement), "HEAD");
    if (reply.status === 404) return null;
    if (!reply.ok) throw new Error("Storage could not verify the file");
    const size = Number(reply.headers.get("content-length"));
    const etag = reply.headers.get("etag");
    if (!Number.isSafeInteger(size) || size < 0 || !etag) throw new Error("Storage returned invalid file metadata");
    return { size, etag };
  }
  async function signLink(url, method, seconds, headers = {}) {
    url.searchParams.set("X-Amz-Expires", String(seconds));
    const req = await aws.sign(url.toString(), { method, headers, aws: { signQuery: true, allHeaders: true } });
    return req.url;
  }
  return {
    // GET of just the bucket header verifies the bucket and key without listing
    // any objects, whether or not any files have been uploaded.
    async check() {
      const reply = await signedFetch(new URL(endpoint + "/" + segment(bucket)), "HEAD");
      if (!reply.ok) throw new Error("Could not reach the configured private bucket");
    },
    presignUpload(id, mime, seconds) {
      return signLink(obj("staging", id), "PUT", seconds, { "Content-Type": mime });
    },
    async confirm(id, mime, placement) {
      const existing = await head("files", id, placement);
      if (existing) return existing.size;
      const pending = await head("staging", id);
      if (!pending) return null;
      const copy = await signedFetch(obj("files", id, placement), "PUT", {
        "x-amz-copy-source": "/" + segment(bucket) + "/" + path("staging", id),
        "x-amz-copy-source-if-match": pending.etag,
        "cf-copy-destination-if-none-match": "*",
        "x-amz-metadata-directive": "REPLACE",
        "content-type": mime,
      });
      // Compatible APIs may put an error inside a 200 CopyObject response.
      if (!copy.ok || !/<CopyObjectResult[>\s]/.test(await copy.text())) {
        const copied = await head("files", id, placement);
        if (!copied) throw new Error("Storage could not finalize this upload");
        return copied.size;
      }
      // The old signed PUT can only update a staging key. Removing it here
      // is best effort; a staging-prefix lifecycle rule sweeps retries.
      await signedFetch(obj("staging", id), "DELETE").catch(() => {});
      return pending.size;
    },
    async startMultipart(id, placement, mime) {
      const url = obj("files", id, placement);
      url.searchParams.set("uploads", "");
      const response = await signedFetch(url, "POST", { "content-type": mime });
      const xml = await response.text();
      const upload = xml.match(/<UploadId>([A-Za-z0-9_+/=-]{1,1024})<\/UploadId>/)?.[1];
      if (!response.ok || !upload) throw new Error("R2 could not create a multipart upload");
      return upload;
    },
    signPart(id, placement, upload, part, seconds) {
      const url = obj("files", id, placement);
      url.searchParams.set("uploadId", upload);
      url.searchParams.set("partNumber", String(part));
      return signLink(url, "PUT", seconds);
    },
    async listParts(id, placement, upload) {
      const url = obj("files", id, placement);
      url.searchParams.set("uploadId", upload);
      const response = await signedFetch(url, "GET");
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("R2 could not verify uploaded parts");
      const xml = await response.text();
      if (!/<ListPartsResult[>\s]/.test(xml) || /<IsTruncated>true<\/IsTruncated>/.test(xml)) throw new Error("Invalid R2 parts listing");
      return [...xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)].map((match) => {
        const part = match[1];
        const etag = part.match(/<ETag>((?:"|&quot;)[a-f0-9-]{1,128}(?:"|&quot;))<\/ETag>/i)?.[1]?.replaceAll("&quot;", '"');
        const number = Number(part.match(/<PartNumber>(\d+)<\/PartNumber>/)?.[1]);
        const size = Number(part.match(/<Size>(\d+)<\/Size>/)?.[1]);
        if (!etag || !Number.isSafeInteger(number) || !Number.isSafeInteger(size)) throw new Error("Invalid R2 part metadata");
        return { number, size, etag };
      });
    },
    async completeMultipart(id, placement, upload, parts) {
      const url = obj("files", id, placement);
      url.searchParams.set("uploadId", upload);
      const xml = "<CompleteMultipartUpload>" + parts.map(({ number, etag }) =>
        "<Part><PartNumber>" + number + "</PartNumber><ETag>" + etag + "</ETag></Part>").join("") + "</CompleteMultipartUpload>";
      const req = await aws.sign(url.toString(), { method: "POST", headers: { "Content-Type": "application/xml" }, body: xml, aws: { allHeaders: true } });
      const response = await fetchImpl(req, { signal: AbortSignal.timeout(25_000), redirect: "error" });
      if (!response.ok || !/<CompleteMultipartUploadResult[>\s]/.test(await response.text())) throw new Error("R2 could not finalize the upload");
    },
    async completedSize(id, placement) {
      return (await head("files", id, placement))?.size ?? null;
    },
    download(id, filename, mime, preview, seconds = 900, placement) {
      const url = obj("files", id, placement);
      const inline = preview && inlineTypes.test(mime);
      url.searchParams.set("response-content-type", inline ? mime : "application/octet-stream");
      url.searchParams.set("response-content-disposition", (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + segment(filename));
      url.searchParams.set("response-cache-control", "private, no-store");
      return signLink(url, "GET", seconds);
    },
    async delete(id, placement) {
      const reply = await signedFetch(obj("files", id, placement), "DELETE");
      if (!reply.ok) throw new Error("Storage could not delete the file");
    },
  };
}
