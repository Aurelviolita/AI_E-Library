export function Brand({ compact = false }: { compact?: boolean }) {
  const logoSrc = `${import.meta.env.BASE_URL}logo.png?v=3`;
  return (
    <div className="brand">
      <div className="brand-icon brand-icon-logo">
        <img src={logoSrc} alt="Logo e-Library" />
      </div>
      {!compact && <div><strong>e-Library</strong></div>}
    </div>
  );
}
