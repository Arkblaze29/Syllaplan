const COPY = {
  good: { cls: 'ok', title: 'Text extracted cleanly' },
  fair: { cls: 'warn', title: 'Some of the text is messy — double-check the results' },
  poor: { cls: 'error', title: 'This PDF’s text is too garbled to read reliably' },
};

export default function QualityBanner({ quality }) {
  const c = COPY[quality.level];
  if (quality.level === 'good') {
    return (
      <p className="alert ok small">
        ✓ {c.title} ({quality.stats.tokens} words).
      </p>
    );
  }
  return (
    <div className={`alert ${c.cls}`} role="status">
      <strong>{c.title}</strong>
      <ul>
        {quality.issues.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      {quality.level === 'poor' && (
        <p>
          We stopped before sending it to the AI. Try exporting the syllabus again as a PDF (e.g.
          “Save as PDF” from Word or Google Docs), or use a version with selectable text.
        </p>
      )}
    </div>
  );
}
