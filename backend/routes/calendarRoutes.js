const express = require('express');
const router = express.Router();
const verifyToken = require('../middleware/authMiddleware');
const Meeting = require('../models/Meeting');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const googleCalendar = require('../services/googleCalendar');
const { mine } = require('../services/meetingService');
const { sendInternalError } = require('../utils/errorResponses');
const { isCalendarDay } = require('../utils/taskFields');

const holidayCache = new Map();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

router.get('/holidays', verifyToken, async (req, res) => {
    const year = parseInt(req.query.year, 10) || new Date().getFullYear();
    const countryCode = (req.query.countryCode || 'US').toUpperCase();

    if (!/^[A-Z]{2}$/.test(countryCode)) {
        // If the 'countryCode' is invalid, this line sends an HTTP 400 (Bad Request) status code to the client. .json() sends a JSON response body containing an error message. 'return' stops further execution of the function.
        return res.status(400).json({ message: 'Invalid countryCode. Use ISO 3166-1 alpha-2 (e.g. US, IN, GB).' });
    }

    if (year < 1900 || year > 2100) {
        // If the 'year' is out of the valid range, this line sends an HTTP 400 (Bad Request) status code to the client with a JSON error message. 'return' stops further execution.
        return res.status(400).json({ message: 'Year must be between 1900 and 2100.' });
    }

    const cacheKey = `${year}-${countryCode}`;
    const cached = holidayCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return res.json(cached.data);
    }

    try {
        const url = `https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });

        if (response.status === 404) {
            return res.status(404).json({ message: `No holidays found for country code "${countryCode}".` });
        }

        if (!response.ok) {
            return res.json([]);
        }

        const data = await response.json();
        if (!Array.isArray(data)) {
            return res.json([]);
        }

        const holidays = data.map((h) => ({
            date: h.date,
            localName: h.localName,
            name: h.name,
            countryCode: h.countryCode || countryCode,
            fixed: h.fixed,
            global: h.global,
            types: h.types || [],
        }));

        holidayCache.set(cacheKey, { timestamp: Date.now(), data: holidays });
        res.json(holidays);
    } catch (error) {
        console.warn('Error fetching holidays from external service:', error);
        res.json([]);
    }
});

let countriesCache = null;
const COUNTRIES_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

router.get('/countries', verifyToken, async (_req, res) => {
    if (countriesCache && Date.now() - countriesCache.timestamp < COUNTRIES_CACHE_TTL) {
        return res.json(countriesCache.data);
    }

    try {
        const response = await fetch('https://date.nager.at/api/v3/AvailableCountries', { signal: AbortSignal.timeout(8000) });

        if (!response.ok) {
            // If the 'response.ok' is 'false', this line sends an HTTP 502 (Bad Gateway) status code to the client with a generic JSON error message. 'return' stops further execution.
            return res.status(502).json({ message: 'Failed to fetch countries from Nager.Date API.' });
        }

        const data = await response.json();

        countriesCache = { timestamp: Date.now(), data };

        res.json(data);
    } catch (error) {
        console.error('Error fetching countries:', error);
        res.status(500).json({ message: 'Server error fetching countries.' });
    }
});

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 100;

/**
 * Everything dated for this person between two days: due tasks of their projects,
 * their meetings, and their Google events when connected.
 */
router.get('/events', verifyToken, async (req, res) => {
    const { from, to } = req.query;
    if (!isCalendarDay(from) || !isCalendarDay(to) || from > to) {
        return res.status(400).json({ message: 'from and to must be days like 2026-01-31' });
    }
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    if (end - start > MAX_RANGE_DAYS * DAY_MS) {
        return res.status(400).json({ message: `At most ${MAX_RANGE_DAYS} days at a time` });
    }
    // The person's own day can start or end up to a day away from the UTC one.
    const windowStart = new Date(+start - DAY_MS);
    const windowEnd = new Date(+end + 2 * DAY_MS);
    const { uid } = req.user;

    try {
        const [tasks, meetings, google] = await Promise.all([
            dueTasks(uid, from, to),
            Meeting.find({
                $and: [mine(uid), { startTime: { $gte: windowStart, $lt: windowEnd }, status: { $ne: 'cancelled' } }],
            }).sort({ startTime: 1 }).limit(500).lean(),
            googleCalendar.listEvents(uid, windowStart, windowEnd),
        ]);
        res.json({
            tasks,
            meetings: meetings.map((meeting) => ({
                id: String(meeting._id),
                title: meeting.title,
                start: meeting.startTime,
                end: meeting.endTime || new Date(+new Date(meeting.startTime) + 60 * 60 * 1000),
                meetLink: meeting.meetLink,
                organizerId: meeting.organizerId,
            })),
            google: google.events,
            googleFailed: google.failed,
        });
    } catch (error) {
        sendInternalError(res, error, 'Could not load the calendar');
    }
});

async function dueTasks(uid, from, to) {
    const projects = await Project.find({ $or: [{ ownerUid: uid }, { team: uid }] }).select('name').lean();
    const steps = await Step.find({ projectId: { $in: projects.map((project) => project._id) } }).select('projectId').lean();
    const nameById = new Map(projects.map((project) => [String(project._id), project.name]));
    const projectByStep = new Map(steps.map((step) => [String(step._id), String(step.projectId)]));
    const tasks = await ProjectTask.find({
        stepId: { $in: steps.map((step) => step._id) },
        dueDate: { $gte: from, $lte: to },
    }).sort({ dueDate: 1 }).limit(1000).lean();
    return tasks.map((task) => {
        const projectId = projectByStep.get(String(task.stepId));
        return {
            id: String(task._id),
            number: task.number,
            title: task.title,
            dueDate: task.dueDate,
            status: task.status,
            priority: task.priority || null,
            assignedTo: task.assignedTo || null,
            assignedToName: task.assignedToName || null,
            projectId,
            projectName: nameById.get(projectId),
        };
    });
}

module.exports = router;