/** Validation for the task fields people can set, shared by every route that writes a task. */

const { RequestError } = require('./requestError');

const STATUSES = ['Ready', 'Active', 'In Progress', 'Done', 'PR Raised'];
/** Older names still found in stored tasks and sent by older clients. */
const LEGACY_STATUSES = { Pending: 'Ready', Backlog: 'Ready', Completed: 'Done', 'In Review': 'PR Raised' };
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const MAX = { title: 200, description: 10000, label: 30, labels: 10 };

const bad = (message) => new RequestError(400, message);

/** A calendar day without a time, so it is the same day in every time zone. */
const isCalendarDay = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

const cleaners = {
  title: (value) => {
    if (typeof value !== 'string' || !value.trim()) throw bad('Task title is required');
    if (value.trim().length > MAX.title) throw bad(`Task title can be at most ${MAX.title} characters`);
    return value.trim();
  },
  description: (value) => {
    if (value === null || value === '') return null;
    if (typeof value !== 'string') throw bad('Invalid description');
    if (value.length > MAX.description) throw bad('Description is too long');
    return value;
  },
  status: (value) => {
    const status = LEGACY_STATUSES[value] || value;
    if (!STATUSES.includes(status)) throw bad('Invalid status');
    return status;
  },
  priority: (value) => {
    if (value === null || value === '') return null;
    if (!PRIORITIES.includes(value)) throw bad('Invalid priority');
    return value;
  },
  dueDate: (value) => {
    if (value === null || value === '') return null;
    if (!isCalendarDay(value)) throw bad('Invalid due date');
    return value;
  },
  labels: (value) => {
    if (!Array.isArray(value) || value.some((label) => typeof label !== 'string')) throw bad('Invalid labels');
    const labels = [...new Set(value.map((label) => label.trim()).filter(Boolean))];
    if (labels.length > MAX.labels) throw bad(`A task can have at most ${MAX.labels} labels`);
    if (labels.some((label) => label.length > MAX.label)) throw bad(`A label can be at most ${MAX.label} characters`);
    return labels;
  },
  order: (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw bad('Invalid position');
    return value;
  },
};

/** The known task fields present in `body`, cleaned. Throws RequestError on a bad value. */
const cleanTaskFields = (body = {}) => {
  const fields = {};
  for (const [name, clean] of Object.entries(cleaners)) {
    if (body[name] !== undefined) fields[name] = clean(body[name]);
  }
  return fields;
};

module.exports = { MAX, STATUSES, PRIORITIES, cleanTaskFields, isCalendarDay };
