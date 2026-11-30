// Usage:
//   npm run check:extract -- [path/to/file.pdf]   live extraction (2 Gemini calls), then checks
//   npm run check:extract -- --from demo/extraction.json   check a saved result, no API calls
// For the demo syllabus, every deterministic fact must pass or the command exits non-zero.
import { readFile } from 'node:fs/promises';
import { readPdf, assessTextQuality } from '../server/lib/pdf.js';
import { extractOutline } from '../server/lib/extract.js';

const fromAt = process.argv.indexOf('--from');
const saved = fromAt > 0 ? process.argv[fromAt + 1] : null;
const file = saved ? 'demo/syllabus.pdf' : (process.argv[2] ?? 'demo/syllabus.pdf');

let outline;
if (saved) {
  const result = JSON.parse(await readFile(saved, 'utf8'));
  outline = result.outline;
  console.log(`checking saved result ${saved} (model ${result.model}, saved ${result.savedAt})`);
} else {
  const { pageCount, text } = await readPdf(await readFile(file));
  console.log('quality:', assessTextQuality(text, pageCount).level);
  const t0 = Date.now();
  try {
    outline = await extractOutline(text);
  } catch (err) {
    console.error(`Extraction failed: ${err.message}`);
    process.exit(1);
  }
  console.log(`extraction took ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  console.log(JSON.stringify(outline, null, 2));
}

/** MATLAB chapter → the class day it is taught (from the demo syllabus's schedule). */
const MATLAB_DAYS = {
  1: '2026-12-22',
  2: '2026-12-23',
  3: '2026-12-24',
  4: '2026-12-29',
  5: '2027-01-02',
  6: '2027-01-06',
};
/** The date a topic is planned on: its own verified date, else its verified session's. */
const plannedDate = (t) =>
  (t.taughtOnCheck === 'verified' && t.taughtOn) ||
  outline.sessions.find((s) => s.label === t.session && s.dateSource === 'syllabus')?.date ||
  null;

if (file === 'demo/syllabus.pdf') {
  const find = (re) => outline.assessments.find((a) => re.test(a.name));
  const expect = [
    ['13 sessions', outline.sessions.length === 13],
    ['first session 2026-12-22', outline.sessions[0]?.date === '2026-12-22'],
    ['last session 2027-01-08', outline.sessions.at(-1)?.date === '2027-01-08'],
    ['Quiz #1 2026-12-28', find(/quiz\s*#?\s*1/i)?.date === '2026-12-28'],
    ['Quiz #2 2027-01-04', find(/quiz\s*#?\s*2/i)?.date === '2027-01-04'],
    ['Quiz #3 2027-01-07', find(/quiz\s*#?\s*3/i)?.date === '2027-01-07'],
    ['Final 2027-01-08', find(/final/i)?.date === '2027-01-08'],
    ['Onramp 2026-12-28', find(/onramp/i)?.date === '2026-12-28'],
    ['Midterm 1 undated', find(/midterm.*1/i) && find(/midterm.*1/i).date === null],
    ['Midterm 2 undated', find(/midterm.*2/i) && find(/midterm.*2/i).date === null],
    [
      'topics dated (≥ 10 verified)',
      outline.topics.filter((t) => t.taughtOnCheck === 'verified').length >= 10,
    ],
    [
      'MATLAB Ch 1–6 on their class days',
      Object.entries(MATLAB_DAYS).every(([n, day]) =>
        outline.topics.some(
          (t) =>
            new RegExp(`matlab.*\\bch(apter|\\.)?\\s*${n}\\b`, 'i').test(
              `${t.track ?? ''} ${t.title} ${t.reference ?? ''}`,
            ) && plannedDate(t) === day,
        ),
      ),
    ],
    ['class 09:30–12:25', /09:30.*12:25/.test(outline.course.meetingTime ?? '')],
    [
      'grading 30/30/20/10/10',
      JSON.stringify(outline.grading.map((g) => g.weight)) === '[30,30,20,10,10]',
    ],
    [
      'sessions dated & verified (13)',
      outline.sessions.length === 13 && outline.sessions.every((s) => s.dateSource === 'syllabus'),
    ],
    ['topics carry session labels (≥ 15)', outline.topics.filter((t) => t.session).length >= 15],
  ];
  console.log('\n===== DEMO FACT CHECK =====');
  for (const [label, ok] of expect) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);

  // Known contradictions in the demo syllabus (found by hand). Reported, not
  // asserted: the audit is best-effort. An issue counts only if its own summary
  // states the problem — words merely appearing inside a quote do not count.
  const said = outline.issues.map((i) => `${i.item} ${i.summary}`.toLowerCase());
  const reported = (...res) => said.some((s) => res.every((re) => re.test(s)));
  const known = [
    [
      'one midterm vs Midterm Exam 1 & 2',
      reported(/midterm/, /\b(one|single|an?)\b/, /\b(two|1 and 2|exam 1|exam 2)\b/),
    ],
    ['Midterm 1 "Sections 1-2" vs Chapters', reported(/midterm/, /section/, /chapter/)],
    ['Final MATLAB Ch 1–6 vs 5–6', reported(/final/, /1\s*[–-]\s*6/, /5\s*[–-]\s*6/)],
    ['Onramp "Week 1" vs due Dec 28', reported(/onramp/, /week 1/, /(dec(ember)? 28|28 dec)/)],
  ];
  console.log('\n===== KNOWN CONTRADICTIONS (summary must state it) =====');
  if (!outline.checks.issuesChecked) console.log('(audit did not finish in time)');
  for (const [label, ok] of known) console.log(`${ok ? 'REPORTED' : 'MISSED  '}  ${label}`);

  const failed = expect.filter(([, ok]) => !ok).length;
  if (failed) {
    console.error(`\n${failed} demo fact check(s) failed.`);
    process.exitCode = 1;
  }
}
