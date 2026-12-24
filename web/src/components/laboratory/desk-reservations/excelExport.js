/**
 * Zero-dependency ECMA-376 OpenXML (.xlsx) generator for Best Presence Windows.
 * Produces a genuine .xlsx workbook (Date | Time In | Time Out | Participants)
 * that opens natively in Microsoft Excel, LibreOffice Calc, and Google Sheets
 * without format-mismatch warnings or CSV delimiter/locale issues.
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildStoredZip(entries) {
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      entry.data instanceof Uint8Array
        ? entry.data
        : encoder.encode(String(entry.data));
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
    };
  });

  // Fixed valid DOS timestamp (2026-01-01 12:00:00) for deterministic output
  const dosTime = (12 << 11) | (0 << 5) | 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let localOffset = 0;
  const offsets = [];

  for (const item of prepared) {
    offsets.push(localOffset);
    const size = item.dataBytes.length;

    view.setUint32(localOffset, 0x04034b50, true); // Local file header signature
    view.setUint16(localOffset + 4, 20, true); // Version needed (2.0)
    view.setUint16(localOffset + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(localOffset + 8, 0, true); // Compression: STORE (0)
    view.setUint16(localOffset + 10, dosTime, true);
    view.setUint16(localOffset + 12, dosDate, true);
    view.setUint32(localOffset + 14, item.crc, true);
    view.setUint32(localOffset + 18, size, true);
    view.setUint32(localOffset + 22, size, true);
    view.setUint16(localOffset + 26, item.nameBytes.length, true);
    view.setUint16(localOffset + 28, 0, true);

    out.set(item.nameBytes, localOffset + 30);
    out.set(item.dataBytes, localOffset + 30 + item.nameBytes.length);
    localOffset += 30 + item.nameBytes.length + size;
  }

  const centralStart = localOffset;
  let centralOffset = centralStart;

  for (let idx = 0; idx < prepared.length; idx += 1) {
    const item = prepared[idx];
    const size = item.dataBytes.length;

    view.setUint32(centralOffset, 0x02014b50, true); // Central directory signature
    view.setUint16(centralOffset + 4, 20, true); // Version made by
    view.setUint16(centralOffset + 6, 20, true); // Version needed
    view.setUint16(centralOffset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(centralOffset + 10, 0, true); // STORE (0)
    view.setUint16(centralOffset + 12, dosTime, true);
    view.setUint16(centralOffset + 14, dosDate, true);
    view.setUint32(centralOffset + 16, item.crc, true);
    view.setUint32(centralOffset + 20, size, true);
    view.setUint32(centralOffset + 24, size, true);
    view.setUint16(centralOffset + 28, item.nameBytes.length, true);
    view.setUint16(centralOffset + 30, 0, true); // Extra len
    view.setUint16(centralOffset + 32, 0, true); // Comment len
    view.setUint16(centralOffset + 34, 0, true); // Disk start
    view.setUint16(centralOffset + 36, 0, true); // Internal attrs
    view.setUint32(centralOffset + 38, 0, true); // External attrs
    view.setUint32(centralOffset + 42, offsets[idx], true);

    out.set(item.nameBytes, centralOffset + 46);
    centralOffset += 46 + item.nameBytes.length;
  }

  // End of Central Directory Record
  view.setUint32(centralOffset, 0x06054b50, true);
  view.setUint16(centralOffset + 4, 0, true);
  view.setUint16(centralOffset + 6, 0, true);
  view.setUint16(centralOffset + 8, prepared.length, true);
  view.setUint16(centralOffset + 10, prepared.length, true);
  view.setUint32(centralOffset + 12, centralOffset - centralStart, true);
  view.setUint32(centralOffset + 16, centralStart, true);
  view.setUint16(centralOffset + 20, 0, true);

  return out;
}

/**
 * Extracts one row per day from `days` with the #1 Best presence window:
 * { date, timeIn, timeOut, participants }
 */
export function buildBestWindowsExportRows(days = [], delimiter = ', ') {
  if (!Array.isArray(days)) return [];
  return days.map((day) => {
    const topWindows = Array.isArray(day?.topWindows) ? day.topWindows : [];
    const bestWin = topWindows[0] || null;
    if (!bestWin) {
      return {
        date: String(day?.date || ''),
        timeIn: '',
        timeOut: '',
        participants: '',
      };
    }

    const persons = Array.isArray(bestWin.persons) ? bestWin.persons : [];
    const names = persons
      .map((p) =>
        typeof p?.name === 'string'
          ? p.name.trim().replace(/^[=+\-@]+/, '').trim()
          : '',
      )
      .filter(Boolean);

    return {
      date: String(day?.date || ''),
      timeIn: String(bestWin.startTime || ''),
      timeOut: String(bestWin.endTime || ''),
      participants: names.join(delimiter),
    };
  });
}

function inlineStrCell(ref, styleIdx, value) {
  return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
    value,
  )}</t></is></c>`;
}

/**
 * Builds a complete OpenXML (.xlsx) byte array for the Best Presence Windows table.
 */
export function generateBestWindowsXlsxBytes(days = [], delimiter = ', ') {
  const rows = buildBestWindowsExportRows(days, delimiter);
  const maxParticipantsLen = rows.reduce(
    (max, r) => Math.max(max, r.participants.length),
    20,
  );
  const participantsColWidth = Math.min(90, Math.max(38, maxParticipantsLen + 6));

  const xmlRows = [];
  // Header row (Row 1)
  xmlRows.push(
    `<row r="1" ht="24" customHeight="1">${[
      inlineStrCell('A1', 1, 'Date'),
      inlineStrCell('B1', 1, 'Time In'),
      inlineStrCell('C1', 1, 'Time Out'),
      inlineStrCell('D1', 1, 'Participants'),
    ].join('')}</row>`,
  );

  rows.forEach((row, idx) => {
    const rNum = idx + 2;
    xmlRows.push(
      `<row r="${rNum}">${[
        inlineStrCell(`A${rNum}`, 2, row.date),
        inlineStrCell(`B${rNum}`, 2, row.timeIn),
        inlineStrCell(`C${rNum}`, 2, row.timeOut),
        inlineStrCell(`D${rNum}`, 3, row.participants),
      ].join('')}</row>`,
    );
  });

  const lastRowNum = Math.max(1, rows.length + 1);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Best Presence Windows" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
  </cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="15" customWidth="1"/>
    <col min="2" max="2" width="12" customWidth="1"/>
    <col min="3" max="3" width="12" customWidth="1"/>
    <col min="4" max="4" width="${participantsColWidth}" customWidth="1"/>
  </cols>
  <sheetData>${xmlRows.join('')}</sheetData>
  <autoFilter ref="A1:D${lastRowNum}"/>
</worksheet>`;

  return buildStoredZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ]);
}

/**
 * Triggers a browser download of the Best Presence Windows .xlsx file.
 */
export function downloadBestWindowsExcel({
  days = [],
  roomLabel = 'room',
  startDate = '',
  endDate = '',
  windowHours = 6,
}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const bytes = generateBestWindowsXlsxBytes(days, ', ');
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const safeRoom = String(roomLabel || 'room')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'room';
  const rangePart =
    startDate && endDate ? `-${startDate}_to_${endDate}` : '';
  const filename = `best-presence-windows-${safeRoom}${rangePart}-${windowHours}h.xlsx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
