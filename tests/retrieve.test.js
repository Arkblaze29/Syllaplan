import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { WHOLE_NOTES_PAGES, pickPages } from '../src/lib/retrieve.js';

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const notes = await json('../demo/notes.json');
const { outline } = await json('../demo/extraction.json');
const topics = outline.topics;
const withSub = (re) => topics.find((t) => (t.subtopics ?? []).some((s) => re.test(s)));
const titled = (title) => topics.find((t) => t.title === title);
const inOrder = (pages) => pages.every((p, i) => i === 0 || pages[i - 1].page < p.page);

test('LU topic finds LU pages', () => {
  const r = pickPages(withSub(/LU-Decomposition/), notes.pages);
  assert.equal(r.covered, true);
  assert.ok(r.pages.length >= 1 && r.pages.length <= 6);
  assert.ok(inOrder(r.pages));
  assert.ok(r.pages.some((p) => /LU factori[sz]ation/i.test(p.text)));
});

test('SVD topic finds singular value pages', () => {
  const r = pickPages(titled('Singular Value Decomposition'), notes.pages);
  assert.equal(r.covered, true);
  assert.ok(r.pages.some((p) => /singular value/i.test(p.text)));
});

test('every maths demo topic is covered', () => {
  for (const t of topics.filter((t) => !t.track)) {
    assert.equal(pickPages(t, notes.pages).covered, true, t.title);
  }
});

test('a track topic needs its track on the page', () => {
  const matlab = topics.filter((t) => t.track === 'MATLAB');
  assert.ok(matlab.length >= 6);
  for (const t of matlab)
    assert.deepEqual(pickPages(t, notes.pages), { pages: [], covered: false });
});

test('small notes go whole', () => {
  const few = [1, 2, 3].map((page) => ({ file: 'n.pdf', page, text: `eigenvalues, page ${page}` }));
  assert.ok(WHOLE_NOTES_PAGES === 30);
  assert.deepEqual(pickPages({ title: 'Eigenvalues' }, few), { pages: few, covered: true });
});

test('pasted notes win', () => {
  assert.deepEqual(pickPages(titled('Vectors'), notes.pages, { pasted: 'some text' }), {
    pages: [{ file: 'Pasted notes', page: 1, text: 'some text' }],
    covered: true,
  });
});

test('nothing matches', () => {
  assert.equal(pickPages({ title: 'Quantum chromodynamics' }, notes.pages).covered, false);
});

test('small notes on another topic do not cover it', () => {
  // One 20-page handout on vectors must not be passed off as notes for SVD.
  const handout = notes.pages.filter((p) => p.page >= 60 && p.page < 80);
  assert.ok(pickPages({ title: 'Vectors' }, handout).covered);
  assert.deepEqual(pickPages({ title: 'Singular Value Decomposition' }, handout), {
    pages: [],
    covered: false,
  });
});

test('small but dense notes stay under the quiz request limit', () => {
  // 30 pages × 7,500 chars = 225k, over the 200 KB request body: send the best pages only.
  const dense = Array.from({ length: 30 }, (_, i) => ({
    file: 'dense.pdf',
    page: i + 1,
    text: `Page ${i + 1}: eigenvalues and eigenvectors of a matrix. `.repeat(140).slice(0, 7500),
  }));
  const r = pickPages({ title: 'Eigenvalues' }, dense);
  assert.equal(r.covered, true);
  assert.ok(r.pages.reduce((n, p) => n + p.text.length, 0) <= 150_000);
});

test('subtopic words never count toward topic coverage', () => {
  const r = pickPages({ title: 'Quantum chromodynamics', subtopics: ['vectors'] }, notes.pages);
  assert.deepEqual(r, { pages: [], covered: false });
  const svd = pickPages({ title: 'Singular Value Decomposition', subtopics: ['vectors'] }, [
    { file: 'n.pdf', page: 1, text: 'We add vectors by adding their entries one at a time.' },
  ]);
  assert.equal(svd.covered, false);
});

test('excerpts always fit the quiz request limits', () => {
  const bytes = (pages) => new TextEncoder().encode(JSON.stringify(pages)).length;
  const long = [{ file: 'b.pdf', page: 1, text: 'Eigenvalues of a matrix. '.repeat(400) }];
  const r1 = pickPages({ title: 'Eigenvalues' }, long);
  assert.equal(r1.covered, true);
  assert.ok(r1.pages.every((p) => p.text.length <= 8000));
  const cjk = Array.from({ length: 25 }, (_, i) => ({
    file: 'c.pdf',
    page: i + 1,
    text: 'Eigenvalues 特征值和特征向量 '.repeat(300).slice(0, 5700),
  }));
  const r2 = pickPages({ title: 'Eigenvalues' }, cjk);
  assert.equal(r2.covered, true);
  assert.ok(bytes(r2.pages) <= 150_000, String(bytes(r2.pages)));
});

// ---- R003: coverage holds for the pages actually returned ----

const hasTitle = (r) => r.pages.some((p) => /eigenvalue/i.test(p.text));

test('R003: subtopic reranking keeps a page that covers the title', () => {
  const topic = {
    title: 'Eigenvalues',
    subtopics: ['computer graphics', 'signals', 'images', 'compression', 'pixels', 'rendering'],
  };
  const pages = [
    ...Array.from({ length: 25 }, (_, i) => ({
      file: 'notes',
      page: i + 1,
      text: 'Eigenvalues are scalars associated with a linear transformation and its eigenvectors. '.repeat(
        8,
      ),
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      file: 'notes',
      page: i + 26,
      text: 'Computer graphics signals images compression pixels rendering. '.repeat(20),
    })),
  ];
  const r = pickPages(topic, pages);
  assert.equal(r.covered, true);
  assert.ok(hasTitle(r), JSON.stringify(r.pages.map((p) => p.page)));
  // Subtopics still choose the rest.
  assert.ok(r.pages.some((p) => /computer graphics/i.test(p.text)));
  assert.ok(r.pages.length <= 6);
  assert.ok(inOrder(r.pages));
});

test('R003: trimming to the byte budget keeps a page that covers the title', () => {
  const bytes = (pages) => new TextEncoder().encode(JSON.stringify(pages)).length;
  const fill = '特征值和特征向量'.repeat(1000);
  // Subtopic pages outrank the two title pages, so the title pages are last in line — and
  // 10 CJK pages are far over the budget, so trimming must drop some.
  const pages = [
    ...Array.from({ length: 8 }, (_, i) => ({
      file: 'c.pdf',
      page: i + 1,
      text: `computer graphics, image compression, pixel rendering. ${fill}`.slice(0, 8000),
    })),
    ...[9, 10].map((page) => ({
      file: 'c.pdf',
      page,
      text: `eigenvalues ${fill}`.slice(0, 8000),
    })),
  ];
  const r = pickPages(
    {
      title: 'Eigenvalues',
      subtopics: ['computer graphics', 'image compression', 'pixel rendering'],
    },
    pages,
    { max: 10 },
  );
  assert.equal(r.covered, true);
  assert.ok(hasTitle(r), JSON.stringify(r.pages.map((p) => p.page)));
  assert.ok(bytes(r.pages) <= 150_000, String(bytes(r.pages)));
  assert.ok(r.pages.length < 10 && r.pages.every((p) => p.text.length <= 8000));
});

test('R003: covered results on the demo notes always quote the topic’s title words', () => {
  // Every maths demo topic: some returned page holds a word of its title.
  const titleWords = (t) =>
    t.title
      .toLowerCase()
      .match(/\p{L}{4,}/gu)
      .map((w) => w.slice(0, 5));
  for (const t of topics.filter((t) => !t.track)) {
    const r = pickPages(t, notes.pages);
    assert.equal(r.covered, true, t.title);
    const text = r.pages.map((p) => p.text.toLowerCase()).join(' ');
    assert.ok(
      titleWords(t).some((w) => text.includes(w)),
      t.title,
    );
  }
});
