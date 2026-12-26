import { API_BASE_URL } from '../lib/utils';
import { getAuthHeaders } from '../lib/auth-headers';
import { apiRequest } from '../lib/api-request';

const API_URL = `${API_BASE_URL}/api/calendar`;

export interface Holiday {
    date: string;
    localName: string;
    name: string;
    countryCode: string;
    fixed: boolean;
    global: boolean;
    types: string[];
}

export interface Country {
    countryCode: string;
    name: string;
}

export const fetchHolidays = async (year: number, countryCode: string): Promise<Holiday[]> => {
    try {
        const headers = await getAuthHeaders();
        const response = await fetch(
            `${API_URL}/holidays?year=${year}&countryCode=${encodeURIComponent(countryCode)}`,
            { headers },
        );
        if (!response.ok) {
            console.warn('Failed to fetch holidays:', response.status);
            return [];
        }
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    } catch (err) {
        console.warn('Error fetching holidays:', err);
        return [];
    }
};

export const fetchCountries = async (): Promise<Country[]> => {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_URL}/countries`, { headers });
    if (!response.ok) {
        console.error('Failed to fetch countries:', response.status);
        return [];
    }
    return response.json();
};

export interface CalendarData {
    tasks: {
        id: string;
        number?: number;
        title: string;
        dueDate: string;
        status: string;
        priority: string | null;
        assignedTo: string | null;
        assignedToName: string | null;
        projectId: string;
        projectName: string;
    }[];
    meetings: { id: string; title: string; start: string; end: string; meetLink: string; organizerId: string }[];
    google: { id: string; title: string; allDay: boolean; start: string; end: string; link: string | null }[];
    /** Google Calendar is connected but could not be read just now. */
    googleFailed: boolean;
}

/** Tasks due, meetings and Google events between two days ('YYYY-MM-DD'), both included. */
export const fetchCalendar = (from: string, to: string) =>
    apiRequest<CalendarData>(`/api/calendar/events?from=${from}&to=${to}`);
