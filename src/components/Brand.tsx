/** A palette-aware version of the three-sheet mark on Nexus' desktop icon. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="nx-brand" aria-label="Nexus Clipboard">
      <svg aria-hidden viewBox="0 0 44 44" fill="none">
        <rect width="44" height="44" rx="15" fill="var(--accent)" />
        <rect x="14" y="12" width="16" height="3.2" rx="1.6" fill="var(--on-accent)" opacity=".42" />
        <rect x="12" y="18.4" width="20" height="3.2" rx="1.6" fill="var(--on-accent)" opacity=".68" />
        <rect x="10" y="25" width="24" height="7.5" rx="3.75" fill="var(--on-accent)" />
      </svg>
      {!compact && (
        <span>
          Nexus
          <small>Clipboard</small>
        </span>
      )}
    </div>
  );
}

/** Original vector art for the one state where there isn't a clip to show. */
export function EmptyStack() {
  return (
    <svg className="nx-stack" viewBox="0 0 228 160" fill="none" aria-hidden>
      <path d="M12 89C12 34 80 5 126 19C179 35 223 56 215 106C209 144 144 142 103 144C63 146 12 130 12 89Z" fill="var(--surface-2)" />
      <g transform="rotate(-15 85 87)">
        <rect x="47" y="37" width="83" height="98" rx="19" fill="var(--secondary)" />
        <circle cx="67" cy="61" r="8" fill="var(--surface)" opacity=".65" />
        <path d="M54 102L67 87L76 93L88 79L98 99" stroke="var(--surface)" opacity=".65" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
      </g>
      <g transform="rotate(10 137 85)">
        <rect x="94" y="25" width="86" height="105" rx="20" fill="var(--tonal)" stroke="var(--surface)" strokeWidth="5"/>
        <rect x="118" y="20" width="38" height="16" rx="8" fill="var(--accent)" />
        <path d="M114 56H158M114 70H149M114 84H137" stroke="var(--on-tonal)" strokeWidth="5" strokeLinecap="round"/>
      </g>
      <path d="M180 88C183 110 189 115 210 119C189 122 183 128 180 150C177 128 171 122 150 119C171 115 177 110 180 88Z" fill="var(--accent)" />
      <circle cx="35" cy="45" r="5.5" fill="var(--accent)" />
      <circle cx="198" cy="56" r="4" fill="var(--secondary)" />
    </svg>
  );
}
