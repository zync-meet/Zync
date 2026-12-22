import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { eachYearOfInterval } from 'date-fns';
import { fetchCalendar, fetchHolidays } from '@/api/calendar';
import { toEntries } from '@/lib/calendar-entries';
import { toDay } from '@/lib/tasks';

const COUNTRY_KEY = 'zync-holiday-country';
const MINE_KEY = 'zync-calendar-only-mine';

/** Everything on the calendar between two days, and the filters both layouts share. */
export const useCalendar = (uid: string | undefined, from: Date, to: Date) => {
  const [country, setCountry] = useState(() => localStorage.getItem(COUNTRY_KEY) || 'US');
  const [onlyMine, setOnlyMine] = useState(() => localStorage.getItem(MINE_KEY) === 'true');
  useEffect(() => localStorage.setItem(COUNTRY_KEY, country), [country]);
  useEffect(() => localStorage.setItem(MINE_KEY, String(onlyMine)), [onlyMine]);

  const fromDay = toDay(from);
  const toDayText = toDay(to);
  const years = eachYearOfInterval({ start: from, end: to }).map((date) => date.getFullYear());

  const calendar = useQuery({
    queryKey: ['calendar', uid, fromDay, toDayText],
    queryFn: () => fetchCalendar(fromDay, toDayText),
    enabled: !!uid,
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
    refetchOnMount: 'always',
  });
  const holidays = useQuery({
    queryKey: ['holidays', country, years.join()],
    queryFn: async () => (await Promise.all(years.map((year) => fetchHolidays(year, country)))).flat(),
    staleTime: 24 * 60 * 60 * 1000,
  });

  const entries = useMemo(
    () => toEntries(calendar.data, { onlyUid: onlyMine ? uid : undefined, holidays: holidays.data }),
    [calendar.data, holidays.data, onlyMine, uid]
  );

  return {
    entries,
    country,
    setCountry,
    onlyMine,
    setOnlyMine,
    isLoading: calendar.isLoading,
    isError: calendar.isError,
    googleFailed: Boolean(calendar.data?.googleFailed),
    reload: calendar.refetch,
  };
};
