import { test, expect } from "bun:test";
import { buildVEvent, buildVTimezone, parseVEvent, foldLine, escapeText } from "./ical";

test("escapeText escapes RFC 5545 special characters", () => {
  expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
});

test("foldLine wraps at 75 octets with CRLF + space", () => {
  const long = "A".repeat(80);
  const folded = foldLine(long);
  expect(folded.split("\r\n ").join("").length).toBe(80);
  expect(folded.split("\r\n ")[0]).toHaveLength(75);
});

test("buildVEvent emits required fields and escapes summary", () => {
  const ical = buildVEvent({
    summary: "Meet, talk; plan",
    start: "2026-05-01T14:00:00Z",
    end: "2026-05-01T15:00:00Z",
  });
  expect(ical).toContain("BEGIN:VCALENDAR");
  expect(ical).toContain("BEGIN:VEVENT");
  expect(ical).toContain("END:VEVENT");
  expect(ical).toContain("END:VCALENDAR");
  expect(ical).toMatch(/UID:[^@]+@caldav-mcp\.local/);
  expect(ical).toContain("DTSTART:20260501T140000Z");
  expect(ical).toContain("DTEND:20260501T150000Z");
  expect(ical).toContain("SUMMARY:Meet\\, talk\\; plan");
  expect(ical).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
});

test("buildVEvent emits all-day event with DATE values", () => {
  const ical = buildVEvent({
    summary: "Holiday",
    start: "2026-05-01",
    end: "2026-05-02",
    allDay: true,
  });
  expect(ical).toContain("DTSTART;VALUE=DATE:20260501");
  expect(ical).toContain("DTEND;VALUE=DATE:20260502");
});

test("buildVEvent includes optional fields", () => {
  const ical = buildVEvent({
    summary: "S",
    start: "2026-05-01T14:00:00Z",
    end: "2026-05-01T15:00:00Z",
    description: "d",
    location: "l",
    rrule: "FREQ=WEEKLY",
    attendees: [{ email: "a@x.com", name: "A", role: "REQ-PARTICIPANT" }],
  });
  expect(ical).toContain("DESCRIPTION:d");
  expect(ical).toContain("LOCATION:l");
  expect(ical).toContain("RRULE:FREQ=WEEKLY");
  expect(ical).toContain('ATTENDEE;CN="A";ROLE=REQ-PARTICIPANT:mailto:a@x.com');
});

test("parseVEvent round-trips a built event", () => {
  const ical = buildVEvent({
    summary: "Standup",
    start: "2026-05-01T14:00:00Z",
    end: "2026-05-01T15:00:00Z",
    description: "Daily",
    location: "Zoom",
  });
  const parsed = parseVEvent(ical);
  expect(parsed.summary).toBe("Standup");
  expect(parsed.start).toBe("2026-05-01T14:00:00.000Z");
  expect(parsed.end).toBe("2026-05-01T15:00:00.000Z");
  expect(parsed.description).toBe("Daily");
  expect(parsed.location).toBe("Zoom");
  expect(parsed.allDay).toBe(false);
});

test("parseVEvent unescapes text", () => {
  const ical = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:x@caldav-mcp.local",
    "DTSTAMP:20260101T000000Z",
    "DTSTART:20260501T140000Z",
    "DTEND:20260501T150000Z",
    "SUMMARY:a\\, b\\; c",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  expect(parseVEvent(ical).summary).toBe("a, b; c");
});

test("buildVEvent with TZID emits wall-clock digits verbatim from naive ISO", () => {
  const ical = buildVEvent({
    summary: "S",
    start: "2026-07-15T14:00:00",
    end: "2026-07-15T15:00:00",
    timezone: "America/Vancouver",
  });
  expect(ical).toContain("DTSTART;TZID=America/Vancouver:20260715T140000");
  expect(ical).toContain("DTEND;TZID=America/Vancouver:20260715T150000");
});

test("buildVEvent with TZID converts zoned ISO to target-zone wall clock", () => {
  // UTC 21:00 on 2026-07-15 is 14:00 America/Vancouver (PDT, UTC-7).
  const ical = buildVEvent({
    summary: "S",
    start: "2026-07-15T21:00:00Z",
    end: "2026-07-15T22:00:00Z",
    timezone: "America/Vancouver",
  });
  expect(ical).toContain("DTSTART;TZID=America/Vancouver:20260715T140000");
  expect(ical).toContain("DTEND;TZID=America/Vancouver:20260715T150000");
});

test("parseVEvent captures TZID and preserves wall-clock time", () => {
  const ical = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:x@caldav-mcp.local",
    "DTSTAMP:20260101T000000Z",
    "DTSTART;TZID=America/Vancouver:20260715T140000",
    "DTEND;TZID=America/Vancouver:20260715T150000",
    "SUMMARY:S",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const parsed = parseVEvent(ical);
  expect(parsed.timezone).toBe("America/Vancouver");
  expect(parsed.start).toBe("2026-07-15T14:00:00");
  expect(parsed.end).toBe("2026-07-15T15:00:00");
});

test("parseVEvent + buildVEvent round-trip preserves TZID without producing NaN", () => {
  const original = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:x@caldav-mcp.local",
    "DTSTAMP:20260101T000000Z",
    "DTSTART;TZID=America/Vancouver:20260715T140000",
    "DTEND;TZID=America/Vancouver:20260715T150000",
    "SUMMARY:S",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const parsed = parseVEvent(original);
  const rebuilt = buildVEvent({
    summary: parsed.summary ?? "",
    start: parsed.start,
    end: parsed.end,
    timezone: parsed.timezone,
    uid: parsed.uid,
  });
  expect(rebuilt).toContain("DTSTART;TZID=America/Vancouver:20260715T140000");
  expect(rebuilt).toContain("DTEND;TZID=America/Vancouver:20260715T150000");
  expect(rebuilt).not.toContain("NaN");
});

test("parseVEvent handles folded lines", () => {
  const ical = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:x@caldav-mcp.local",
    "DTSTAMP:20260101T000000Z",
    "DTSTART:20260501T140000Z",
    "DTEND:20260501T150000Z",
    "SUMMARY:This is a very long summa",
    " ry that was folded",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  expect(parseVEvent(ical).summary).toBe("This is a very long summary that was folded");
});

const unfoldedLines = (ical: string): string[] => ical.replace(/\r\n[ \t]/g, "").split("\r\n");

test("buildVEvent with TZID emits a matching VTIMEZONE before the VEVENT", () => {
  const lines = unfoldedLines(
    buildVEvent({
      summary: "Call",
      start: "2026-06-05T14:00:00",
      end: "2026-06-05T14:30:00",
      timezone: "Europe/Paris",
    }),
  );
  const begin = lines.indexOf("BEGIN:VTIMEZONE");
  const end = lines.indexOf("END:VTIMEZONE");
  expect(begin).toBeGreaterThan(-1);
  expect(end).toBeLessThan(lines.indexOf("BEGIN:VEVENT"));
  expect(lines.slice(begin, end + 1)).toEqual([
    "BEGIN:VTIMEZONE",
    "TZID:Europe/Paris",
    "BEGIN:DAYLIGHT",
    "DTSTART:20250330T020000",
    "TZOFFSETFROM:+0100",
    "TZOFFSETTO:+0200",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "DTSTART:20251026T030000",
    "TZOFFSETFROM:+0200",
    "TZOFFSETTO:+0100",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "END:STANDARD",
    "END:VTIMEZONE",
  ]);
  expect(lines).toContain("DTSTART;TZID=Europe/Paris:20260605T140000");
});

test("buildVTimezone uses nth-weekday rules for North American zones", () => {
  // Not America/Edmonton: Alberta stopped changing clocks in 2026, so newer
  // timezone data has no yearly rule for it.
  const vtz = buildVTimezone("America/New_York", "2026-07-15T14:00:00");
  expect(vtz).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU");
  expect(vtz).toContain("RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU");
  expect(vtz).toContain("TZOFFSETTO:-0400");
  expect(vtz).toContain("TZOFFSETTO:-0500");
});

test("buildVTimezone emits a single fixed STANDARD for zones without DST", () => {
  expect(buildVTimezone("Asia/Kathmandu", "2026-06-05T14:00:00")).toEqual([
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Kathmandu",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0545",
    "TZOFFSETTO:+0545",
    "END:STANDARD",
    "END:VTIMEZONE",
  ]);
});

test("buildVTimezone falls back to dated observances when the rule changes", () => {
  // Brazil abolished DST in 2019, so no single yearly rule spans 2018 to 2020.
  const vtz = buildVTimezone("America/Sao_Paulo", "2019-06-01T10:00:00") ?? [];
  expect(vtz.some((l) => l.startsWith("RRULE:"))).toBe(false);
  expect(vtz).toContain("DTSTART:20190217T000000");
  expect(vtz.filter((l) => l === "BEGIN:STANDARD" || l === "BEGIN:DAYLIGHT")).toHaveLength(3);
});

test("buildVEvent keeps a bare TZID when the zone cannot be resolved", () => {
  const ical = buildVEvent({
    summary: "S",
    start: "2026-07-15T14:00:00",
    end: "2026-07-15T15:00:00",
    timezone: "Pacific Standard Time",
  });
  expect(ical).not.toContain("BEGIN:VTIMEZONE");
  expect(ical).toContain("DTSTART;TZID=Pacific Standard Time:20260715T140000");
});

test("buildVEvent emits no VTIMEZONE for UTC or all-day events", () => {
  const utc = buildVEvent({
    summary: "S",
    start: "2026-07-15T14:00:00Z",
    end: "2026-07-15T15:00:00Z",
  });
  const allDay = buildVEvent({
    summary: "S",
    start: "2026-07-15",
    end: "2026-07-16",
    allDay: true,
    timezone: "Europe/Paris",
  });
  expect(utc).not.toContain("VTIMEZONE");
  expect(allDay).not.toContain("VTIMEZONE");
});

test("parseVEvent ignores VTIMEZONE observance DTSTARTs", () => {
  const parsed = parseVEvent(
    buildVEvent({
      summary: "S",
      start: "2026-07-15T14:00:00",
      end: "2026-07-15T15:00:00",
      timezone: "America/Vancouver",
    }),
  );
  expect(parsed.timezone).toBe("America/Vancouver");
  expect(parsed.start).toBe("2026-07-15T14:00:00");
  expect(parsed.end).toBe("2026-07-15T15:00:00");
});
