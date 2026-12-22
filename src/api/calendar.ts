/**
 * @fileoverview calendar.ts
 * @module calendar
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Client-Side Presentation & Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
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
