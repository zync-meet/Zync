import { describe, expect, it } from 'vitest';
import { formatMeetingTime, meetingTimes, nextHalfHour } from './meetings';

describe('meeting times', () => {
  it('reads the form in local time and adds the length', () => {
    const times = meetingTimes('2026-03-01', '23:45', 30)!;
    expect(new Date(times.startTime)).toEqual(new Date(2026, 2, 1, 23, 45));
    expect(new Date(times.endTime)).toEqual(new Date(2026, 2, 2, 0, 15));
  });

  it('refuses a missing day or time', () => {
    expect(meetingTimes('', '10:00', 30)).toBeNull();
    expect(meetingTimes('2026-03-01', '', 30)).toBeNull();
  });

  it('suggests the next half hour, never the present moment', () => {
    expect(nextHalfHour(new Date(2026, 0, 1, 10, 10))).toEqual(new Date(2026, 0, 1, 10, 30));
    expect(nextHalfHour(new Date(2026, 0, 1, 10, 30))).toEqual(new Date(2026, 0, 1, 11, 0));
  });

  it('shows the start and the end', () => {
    const start = new Date();
    start.setHours(15, 0, 0, 0);
    const text = formatMeetingTime(start.toISOString(), new Date(+start + 30 * 60000).toISOString());
    expect(text).toMatch(/^Today, 3:00\sPM – 3:30\sPM$/);
  });
});
