// Mee Bazar's caption, the same on every login screen and in every top bar.
// It scrolls sideways without a break: two equal halves, moved by exactly one half.
// Phones set to "less motion" show it standing still.
const CAPTION = 'ఇకపై మన ఊరిలో మీ బజార్'

export function Caption() {
  const half = [0, 1, 2].map((i) => <span key={i}>{CAPTION}<i>✦</i></span>)
  return (
    <span className="cap-scroll" role="img" aria-label={CAPTION}>
      <span className="cap-track" aria-hidden="true"><span className="cap-half">{half}</span><span className="cap-half">{half}</span></span>
    </span>
  )
}
