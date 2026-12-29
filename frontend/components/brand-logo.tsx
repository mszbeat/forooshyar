export function BrandLogo({ size = 38, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={['sellora-brand-mark', className].filter(Boolean).join(' ')}
      width={size}
      height={size}
      viewBox="0 0 320 320"
      aria-hidden="true"
      stroke="none"
    >
      <path
        fill="var(--ink)"
        d="M18 108C18 65 50 31 94 31H213C239 31 258 49 258 74C258 83 255 92 250 99C244 87 234 80 216 80H119C96 80 81 97 81 120C81 145 95 161 117 171C103 175 83 174 64 172L21 197Q19 198 20 195L35 155C24 141 18 126 18 108Z"
      />
      <path
        fill="var(--site-accent)"
        d="M143 124H239C275 124 301 152 301 188C301 218 286 243 260 254L267 287Q268 291 264 288L227 260H109C82 260 66 242 69 217C70 210 72 204 75 199C82 211 93 216 109 216H207C223 216 235 204 235 188C235 172 223 160 207 160H143C132 160 123 152 123 142C123 132 131 124 143 124Z"
      />
    </svg>
  );
}
