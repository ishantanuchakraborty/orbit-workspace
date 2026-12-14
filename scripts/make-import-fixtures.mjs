// Builds throwaway .md and .docx fixtures for testing Docs import.
// The .docx is assembled by hand (a zip of stored entries) so this needs no
// document library — it only has to be valid enough for mammoth to read.
import { writeFileSync, mkdirSync } from "node:fs";
import { crc32 } from "node:zlib";

const out = new URL("../.tmp-fixtures/", import.meta.url);
mkdirSync(out, { recursive: true });

/* ------------------------------------------------------------------- zip */

function zip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(text, "utf8");
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // method: stored
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0, 8);
    dir.writeUInt16LE(0, 10);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBuf.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...chunks, dirBuf, end]);
}

/* ------------------------------------------------------------------ docx */

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const para = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>
${para("Client Onboarding Checklist", "Heading1")}
${para("What we collect before the first cycle.")}
${para("Access", "Heading2")}
<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Meta Business Manager</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Instagram handle</w:t></w:r></w:p>
${para("Brand", "Heading2")}
<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold matters.</w:t></w:r><w:r><w:t xml:space="preserve"> And </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>italics too</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p>
</w:body></w:document>`;

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

writeFileSync(
  new URL("onboarding-checklist.docx", out),
  zip([
    ["[Content_Types].xml", contentTypes],
    ["_rels/.rels", rels],
    ["word/document.xml", document],
  ]),
);

/* -------------------------------------------------------------- markdown */

writeFileSync(
  new URL("reel-sop.md", out),
  `# Reel production SOP

How a reel goes from brief to published.

## The three gates

1. Brief approved by the manager
2. Shoot and edit
3. Client sign-off

- [x] Caption checked
- [ ] Hashtags checked

| Gate | Owner | Turnaround |
| --- | --- | --- |
| Brief | Account manager | 1 day |
| Edit | Rahul | 3 days |

> Never skip the brief.

Link to [Aquilyn](https://aquilyn.in) and some \`inline code\`.

<script>alert('xss')</script>
<img src="javascript:alert(1)">
<a href="javascript:alert(2)">bad link</a>
`,
);

console.log("fixtures written to .tmp-fixtures/");
