import type { Core } from '@strapi/strapi';

const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const ICS_DOMAIN = 'airi.utcluj.ro';
const ICS_LINE_BYTE_LIMIT = 75;

export type DeskCalendarInviteInput = {
  reservationDocumentId: string;
  laboratoryTitle: string;
  roomNumber?: string | null;
  deskLabel: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  attendeeEmail: string;
  attendeeName: string;
  organizerEmail?: string;
  organizerName?: string;
  siteUrl?: string | null;
  laboratorySlug?: string | null;
  now?: Date;
};

function sanitizeHeaderSingleLine(value: unknown): string {
  return String(value ?? '')
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeIcsText(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function escapeIcsParam(value: unknown): string {
  return sanitizeHeaderSingleLine(value).replace(/["\\;:]/g, '');
}

export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let chunk = '';
  let size = 0;

  for (const char of String(line)) {
    const charSize = encoder.encode(char).length;
    const limit = chunks.length === 0 ? ICS_LINE_BYTE_LIMIT : ICS_LINE_BYTE_LIMIT - 1;
    if (size + charSize > limit) {
      chunks.push(chunk);
      chunk = '';
      size = 0;
    }
    chunk += char;
    size += charSize;
  }

  chunks.push(chunk);
  return chunks.join('\r\n ');
}

function formatUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function formatLocalWallDateTime(dateIso: string, clockTime: string): string {
  const cleanDate = String(dateIso || '').trim().replace(/-/g, '');
  const cleanTime = String(clockTime || '').trim().slice(0, 5).replace(/:/g, '');
  return `${cleanDate}T${cleanTime}00`;
}

function formatFormalDate(dateIso: string): string {
  const clean = sanitizeHeaderSingleLine(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const parsed = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return clean;
  return parsed.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function normalizeDeskShortCode(deskLabel: string): string {
  const clean = sanitizeHeaderSingleLine(deskLabel);
  if (!clean) return 'Desk';
  return clean.replace(/^desk\s+/i, '').trim() || clean;
}

export function extractEmailAddress(rawFrom: unknown): string {
  const raw = sanitizeHeaderSingleLine(rawFrom);
  if (!raw) return `no-reply@${ICS_DOMAIN}`;
  const angleMatch = /<([^<>]+)>/.exec(raw);
  const candidate = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  return EMAIL_PATTERN.test(candidate) ? candidate : `no-reply@${ICS_DOMAIN}`;
}

function extractDisplayNameFromHeader(rawFrom: unknown): string {
  const raw = sanitizeHeaderSingleLine(rawFrom);
  if (!raw) return '';
  const idx = raw.indexOf('<');
  if (idx <= 0) return '';
  return raw.slice(0, idx).replace(/^["']+|["']+$/g, '').trim();
}

export function buildInviteRoomAndDeskTitle(params: {
  laboratoryTitle: string;
  roomNumber?: string | null;
  deskLabel: string;
}): { summary: string; location: string; roomDisplay: string } {
  const title = sanitizeHeaderSingleLine(params.laboratoryTitle) || 'AIRi Laboratory';
  const roomNum = sanitizeHeaderSingleLine(params.roomNumber);
  const desk = sanitizeHeaderSingleLine(params.deskLabel) || 'Desk';

  const titleLower = title.toLowerCase();
  const roomLower = roomNum.toLowerCase();
  const hasRoomInTitle =
    Boolean(roomNum) &&
    (titleLower === roomLower ||
      titleLower.includes(`room ${roomLower}`) ||
      titleLower.includes(`(${roomLower})`));

  const roomDisplay =
    roomNum && !hasRoomInTitle ? `${title} (Room ${roomNum})` : title;
  const deskDisplay = /^desk\b/i.test(desk) ? desk : `Desk ${desk}`;

  return {
    roomDisplay,
    summary: `AIRi Working Hours, ${roomDisplay}, ${deskDisplay}`,
    location: '',
  };
}

export function buildDeskReservationICS(
  input: DeskCalendarInviteInput,
  method: 'REQUEST' | 'CANCEL' = 'REQUEST',
): string {
  const now = input.now instanceof Date ? input.now : new Date();
  const uid = `airi-desk-${sanitizeHeaderSingleLine(input.reservationDocumentId)}@${ICS_DOMAIN}`;
  const dtStamp = formatUtcStamp(now);
  const dtStart = formatLocalWallDateTime(input.date, input.startTime);
  const dtEnd = formatLocalWallDateTime(input.date, input.endTime);

  const { summary: baseSummary, location, roomDisplay } = buildInviteRoomAndDeskTitle({
    laboratoryTitle: input.laboratoryTitle,
    roomNumber: input.roomNumber,
    deskLabel: input.deskLabel,
  });

  const isCancel = method === 'CANCEL';
  const summary = isCancel ? `Canceled: ${baseSummary}` : baseSummary;
  const sequence = isCancel ? 1 : 0;
  const status = isCancel ? 'CANCELLED' : 'CONFIRMED';

  const rawOrganizerFrom = input.organizerEmail || process.env.SMTP_DEFAULT_FROM || '';
  const organizerEmail = extractEmailAddress(rawOrganizerFrom || `no-reply@${ICS_DOMAIN}`);
  const organizerName =
    escapeIcsParam(
      input.organizerName ||
        extractDisplayNameFromHeader(rawOrganizerFrom) ||
        'AIRi Desk Reservations',
    ) || 'AIRi Desk Reservations';

  const attendeeEmail = sanitizeHeaderSingleLine(input.attendeeEmail).toLowerCase();
  const attendeeName = escapeIcsParam(input.attendeeName || attendeeEmail) || 'Researcher';
  const formalDate = formatFormalDate(input.date);
  const deskShort = normalizeDeskShortCode(input.deskLabel);

  const descriptionLines = isCancel
    ? [
        `Your laboratory desk reservation at the Artificial Intelligence Research Institute (AIRi) has been canceled.`,
        ``,
        `Laboratory: ${roomDisplay}`,
        `Desk: ${deskShort}`,
        `Date: ${formalDate}`,
        `Time Interval: ${input.startTime} – ${input.endTime} (Europe/Bucharest)`,
        ``,
        `AIRi @ UTCN`,
      ]
    : [
        `Your laboratory desk reservation at the Artificial Intelligence Research Institute (AIRi) has been confirmed.`,
        ``,
        `Laboratory: ${roomDisplay}`,
        `Desk: ${deskShort}`,
        `Date: ${formalDate}`,
        `Time Interval: ${input.startTime} – ${input.endTime} (Europe/Bucharest)`,
        ``,
        `AIRi @ UTCN`,
      ];

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'PRODID:-//AIRi UTCN//Laboratory Desk Reservations//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    // Full Europe/Bucharest VTIMEZONE (EET UTC+2 / EEST UTC+3) for Outlook, Exchange & Teams
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Bucharest',
    'X-LIC-LOCATION:Europe/Bucharest',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0300',
    'TZNAME:EEST',
    'DTSTART:19700329T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0300',
    'TZOFFSETTO:+0200',
    'TZNAME:EET',
    'DTSTART:19701025T040000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=Europe/Bucharest:${dtStart}`,
    `DTEND;TZID=Europe/Bucharest:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
    ...(location ? [`LOCATION:${escapeIcsText(location)}`] : []),
    'CATEGORIES:AIRi Desk Reservation',
    `SEQUENCE:${sequence}`,
    `STATUS:${status}`,
    'CLASS:PUBLIC',
    'TRANSP:TRANSPARENT',
    // Exchange / Outlook / Teams Working-Elsewhere + Auto-Accept metadata:
    // Shows room & desk on Outlook/Teams calendar without marking user Busy for calls
    // and never touches the room's physical videoconferencing display mailbox.
    `X-MICROSOFT-CDO-BUSYSTATUS:${isCancel ? 'FREE' : 'WORKINGELSEWHERE'}`,
    `X-MICROSOFT-CDO-INTENDEDSTATUS:${isCancel ? 'FREE' : 'WORKINGELSEWHERE'}`,
    'X-MICROSOFT-CDO-ALLDAYEVENT:FALSE',
    `X-MICROSOFT-CDO-APPT-SEQUENCE:${sequence}`,
    'X-MICROSOFT-DISALLOW-COUNTER:TRUE',
    'X-MICROSOFT-CDO-IMPORTANCE:1',
    `ORGANIZER;CN="${organizerName}":mailto:${organizerEmail}`,
    isCancel
      ? `ATTENDEE;CN="${attendeeName}";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;RSVP=FALSE:mailto:${attendeeEmail}`
      : `ATTENDEE;CN="${attendeeName}";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${attendeeEmail}`,
    // Intentionally zero VALARM components (suppresses 15-minute morning popup alarms)
    // and zero room mailbox attendees (keeps physical videoconferencing screens clean).
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendDeskCalendarInviteEmail(
  strapi: Core.Strapi,
  input: DeskCalendarInviteInput,
  method: 'REQUEST' | 'CANCEL' = 'REQUEST',
): Promise<boolean> {
  const attendeeEmail = sanitizeHeaderSingleLine(input.attendeeEmail).toLowerCase();
  if (!EMAIL_PATTERN.test(attendeeEmail)) {
    return false;
  }

  const emailService = (strapi as any)?.plugin?.('email')?.service?.('email');
  if (!emailService || typeof emailService.send !== 'function') {
    return false;
  }

  const { summary: baseSummary, roomDisplay } = buildInviteRoomAndDeskTitle({
    laboratoryTitle: input.laboratoryTitle,
    roomNumber: input.roomNumber,
    deskLabel: input.deskLabel,
  });

  const isCancel = method === 'CANCEL';
  const subject = isCancel ? `Canceled: ${baseSummary}` : baseSummary;
  const icsContent = buildDeskReservationICS(input, method);

  const deskShort = normalizeDeskShortCode(input.deskLabel);
  const formalDate = formatFormalDate(input.date);
  const rawRecipientName = sanitizeHeaderSingleLine(input.attendeeName);
  const greetingName =
    rawRecipientName && !rawRecipientName.includes('@')
      ? rawRecipientName
      : 'Colleague';

  const introLine = isCancel
    ? 'Your laboratory desk reservation at the Artificial Intelligence Research Institute (AIRi) has been canceled, and the corresponding calendar entry has been updated accordingly.'
    : 'Your laboratory desk reservation at the Artificial Intelligence Research Institute (AIRi) is confirmed. Please find your reservation details below:';

  const text = [
    `Dear ${greetingName},`,
    '',
    introLine,
    '',
    `Laboratory: ${roomDisplay}`,
    `Desk: ${deskShort}`,
    `Date: ${formalDate}`,
    `Time Interval: ${input.startTime} – ${input.endTime} (Europe/Bucharest)`,
    '',
    'Kind regards,',
    'AIRi @ UTCN',
    'Artificial Intelligence Research Institute · Technical University of Cluj-Napoca',
  ].join('\n');

  const html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; color: #1e293b; line-height: 1.6; font-size: 14px;">
  <p style="margin: 0 0 14px;">Dear <strong>${escapeHtml(greetingName)}</strong>,</p>
  <p style="margin: 0 0 18px; color: #334155;">${escapeHtml(introLine)}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width: 100%; border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 10px; background-color: #f8fafc; margin: 0 0 20px;">
    <tr>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; width: 130px; color: #64748b; font-weight: 600;">Laboratory</td>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-weight: 600;">${escapeHtml(roomDisplay)}</td>
    </tr>
    <tr>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-weight: 600;">Desk</td>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-weight: 600;">${escapeHtml(deskShort)}</td>
    </tr>
    <tr>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-weight: 600;">Date</td>
      <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #0f172a;">${escapeHtml(formalDate)}</td>
    </tr>
    <tr>
      <td style="padding: 10px 14px; color: #64748b; font-weight: 600;">Time Interval</td>
      <td style="padding: 10px 14px; color: #0f172a;">${escapeHtml(input.startTime)} &ndash; ${escapeHtml(input.endTime)} <span style="color: #64748b; font-size: 12px;">(Europe/Bucharest)</span></td>
    </tr>
  </table>
  <p style="margin: 0; color: #475569; font-size: 13px;">
    Kind regards,<br/>
    <strong style="color: #0f172a;">AIRi @ UTCN</strong><br/>
    <span style="color: #64748b; font-size: 12px;">Artificial Intelligence Research Institute &middot; Technical University of Cluj-Napoca</span>
  </p>
</div>`.trim();

  await emailService.send({
    to: attendeeEmail,
    subject,
    text,
    html,
    icalEvent: {
      filename: isCancel ? 'airi-desk-cancel.ics' : 'airi-desk-reservation.ics',
      method,
      content: icsContent,
    },
  });

  return true;
}
