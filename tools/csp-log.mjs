// The lines of Chrome's log that report a Content Security Policy block (or a mistake in the policy).
export const cspLines = (log) => log.split('\n').filter((line) => /content[- ]security[- ]policy/i.test(line));
