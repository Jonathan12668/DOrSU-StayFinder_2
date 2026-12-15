// Consistent info-card shell for profile columns (same radius, border
// and spacing tokens as the rest of the app).
export default function InfoCard({ title, action, headingLevel = 'h2', className = '', children }) {
  const Heading = headingLevel === 'h3' ? 'h3' : 'h2';
  return (
    <section className={`sf-info-card ${className}`.trim()}>
      {(title || action) && (
        <div className="sf-info-card-head">
          {title && <Heading className="sf-info-card-title">{title}</Heading>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
