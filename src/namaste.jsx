// Mee Bazar's own greeter: a smiling Telugu shopkeeper (white talapaga, green kurta,
// kanduva on the shoulders) who joins his hands and bows. Original drawing.
export function NamasteIcon() {
  return (
    <svg className="namaste-ic" viewBox="0 0 120 124" aria-hidden="true">
      <g className="nm-body">
        {/* kurta and kanduva */}
        <path d="M10 124q2-36 34-42h32q32 6 34 42z" fill="#2FA56B" />
        <path d="M10 124q2-36 34-42l4 1q-22 12-24 41z" fill="#278F5C" />
        <path d="M40 82q-13 3-20 13l5 29h15l-3-26 11-15zM80 82q13 3 20 13l-5 29H80l3-26-11-15z" fill="#FFFDF6" />
        <path d="M23.5 115.500h16M96.5 115.500h-16" stroke="#E2572B" strokeWidth="3.5" /><path d="M24 120h16M96 120H80" stroke="#FFC93C" strokeWidth="2.5" />
        <g className="nm-head">
          <path d="M50 74h20v12q-10 8-20 0z" fill="#B9733F" />
          <ellipse cx="29.5" cy="56" rx="5" ry="6.5" fill="#C9824B" /><ellipse cx="90.5" cy="56" rx="5" ry="6.5" fill="#C9824B" />
          <path d="M31 48q0-18 29-18t29 18v8q0 26-29 26T31 56z" fill="#DB9960" />
          <path d="M31 50q1-6 4-9 0 30 22 41Q31 81 31 56z" fill="#C9824B" opacity=".5" />
          <circle cx="40" cy="64" r="5" fill="#F08A6B" opacity=".55" /><circle cx="80" cy="64" r="5" fill="#F08A6B" opacity=".55" />
          {/* eyes, brows, nose */}
          <g className="nm-eyes"><circle cx="47" cy="54" r="4" fill="#2B1A12" /><circle cx="73" cy="54" r="4" fill="#2B1A12" /><circle cx="48.4" cy="52.6" r="1.3" fill="#fff" /><circle cx="74.4" cy="52.6" r="1.3" fill="#fff" /></g>
          <path d="M40.5 46.500q6-4 12-1M67.5 45.500q6-3 12 1" stroke="#3A2318" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          <path d="M57 60q3 3.6 6 0" stroke="#A8632F" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          {/* smile under a neat moustache */}
          <path d="M50 70q10 10 20 0z" fill="#7C2430" /><path d="M52.5 70.200h15q-1.5 2.6-7.5 2.600t-7.5-2.600z" fill="#fff" />
          <path d="M60 65.500c-4-2.5-10-1.5-14 3.5 5 1.6 10.5 1.6 14-1 3.5 2.6 9 2.6 14 1-4-5-10-6-14-3.500z" fill="#3A2318" />
          {/* talapaga */}
          <path d="M27 45Q22 16 60 13t33 32Q78 34 60 34T27 45z" fill="#FFFDF6" />
          <path d="M27 45q-1.5-9 3-17 14 6 34 4 18-2 26-9 4 8 3 22Q78 34 60 34T27 45z" fill="#EFE7D6" />
          <path d="M31 27q16 7 36 2 14-3.5 20-10" stroke="#E2572B" strokeWidth="3.6" fill="none" strokeLinecap="round" /><path d="M29.5 32q17 7 38 2 15-3.5 22-10" stroke="#FFC93C" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M84 18q4-13 14-14-1 6 3 9-9 2-13 10z" fill="#FFFDF6" /><path d="M96.5 5.500q0 5 3 7.5" stroke="#E2572B" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        </g>
        {/* joined hands */}
        <g className="nm-hands">
          <path d="M34 122q2-15 16-18l8 8-9 12zM86 122q-2-15-16-18l-8 8 9 12z" fill="#2FA56B" />
          <path d="M47.5 103.5 57 114M72.5 103.5 63 114" stroke="#FFC93C" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M60 80.500q-4.5 0-5.6 6l-4.6 17.500q-.8 4 2.2 6.500l8 6z" fill="#E8A86E" /><path d="M60 80.500q4.5 0 5.6 6l4.6 17.500q.8 4-2.2 6.500l-8 6z" fill="#D8935A" />
          <path d="M60 81v34" stroke="#A8632F" strokeWidth="1.4" /><path d="M54.5 104q1.5-6 5-7.500M65.5 104q-1.5-6-5-7.5" stroke="#A8632F" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}
